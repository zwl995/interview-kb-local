import Color from "@tiptap/extension-color";
import Image from "@tiptap/extension-image";
import { TextStyle } from "@tiptap/extension-text-style";
import { Editor, EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  Bold,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  IndentDecrease,
  IndentIncrease,
  List,
  ListOrdered,
  Palette,
  Pilcrow,
  RemoveFormatting
} from "lucide-react";
import { marked } from "marked";
import { useEffect, useRef, useState } from "react";
import TurndownService from "turndown";
import { uploadImage } from "./api";

const colorOptions = ["#111827", "#2563eb", "#16a34a", "#dc2626", "#9333ea", "#ea580c"];

const turndown = new TurndownService({
  bulletListMarker: "-",
  codeBlockStyle: "fenced",
  headingStyle: "atx"
});

turndown.addRule("coloredSpan", {
  filter: (node) => node.nodeName === "SPAN" && (node as HTMLElement).style.color !== "",
  replacement: (content, node) => {
    const color = (node as HTMLElement).style.color;
    return `<span style="color:${color}">${content}</span>`;
  }
});

marked.setOptions({
  breaks: true,
  gfm: true
});

function markdownToHtml(markdown: string) {
  return marked.parse(markdown || "", { async: false }) as string;
}

function htmlToMarkdown(html: string) {
  return turndown.turndown(html).trim();
}

function getPreviousOrderedListNextStart(editor: Editor) {
  const selectionStart = editor.state.selection.from;
  let nextStart = 1;

  editor.state.doc.descendants((node, position) => {
    if (position >= selectionStart) {
      return false;
    }

    if (node.type.name === "orderedList") {
      const start = typeof node.attrs.start === "number" ? node.attrs.start : 1;
      nextStart = start + node.childCount;
    }

    return true;
  });

  return nextStart;
}

function getOrderedListStart(editor: Editor, requestedStart = 1) {
  const nextStart = getPreviousOrderedListNextStart(editor);

  if (nextStart <= 1) {
    return requestedStart;
  }

  // 用户手动输入明显跳号时尊重输入；普通 1./2. 和按钮操作延续前文。
  return requestedStart > nextStart ? requestedStart : nextStart;
}

function toggleOrderedListWithContinuation(editor: Editor) {
  if (editor.isActive("orderedList")) {
    editor.chain().focus().toggleOrderedList().run();
    return;
  }

  const start = getOrderedListStart(editor);
  const chain = editor.chain().focus().toggleOrderedList();

  if (start > 1) {
    chain.updateAttributes("orderedList", { start });
  }

  chain.run();
}

export function AnswerEditor(props: {
  value: string;
  documentKey: string;
  onChange: (value: string) => void;
  onStatus: (message: string) => void;
}) {
  const { value, documentKey, onChange, onStatus } = props;
  const editorRef = useRef<Editor | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastEmittedValueRef = useRef(value);
  const lastLoadedDocumentKeyRef = useRef(documentKey);
  const [isUploading, setIsUploading] = useState(false);

  async function insertImages(files: File[]) {
    const editor = editorRef.current;
    if (!editor || files.length === 0) return;
    setIsUploading(true);
    try {
      for (const file of files) {
        const result = await uploadImage(file);
        editor.chain().focus().setImage({ src: result.url, alt: file.name || "图片" }).run();
      }
      onStatus("图片已插入答案。");
    } catch (error) {
      onStatus(error instanceof Error ? error.message : "图片上传失败。");
    } finally {
      setIsUploading(false);
    }
  }

  const editor = useEditor({
    extensions: [
      StarterKit,
      TextStyle,
      Color,
      Image.configure({
        allowBase64: false,
        inline: false
      })
    ],
    content: markdownToHtml(value),
    editorProps: {
      attributes: {
        class: "answer-editor-content"
      },
      handleTextInput: (_view, from, to, text) => {
        if (text !== " ") return false;

        const editor = editorRef.current;
        if (!editor) return false;

        const { $from } = editor.state.selection;
        if ($from.parent.type.name !== "paragraph") return false;

        const beforeCursor = $from.parent.textBetween(0, $from.parentOffset);
        const match = beforeCursor.match(/^(\d+)\.$/);
        if (!match) return false;

        const requestedStart = Number(match[1]);
        const start = getOrderedListStart(editor, requestedStart);
        const markerFrom = from - beforeCursor.length;
        const chain = editor.chain().focus().deleteRange({ from: markerFrom, to }).toggleOrderedList();

        if (start > 1) {
          chain.updateAttributes("orderedList", { start });
        }

        return chain.run();
      },
      handleKeyDown: (_view, event) => {
        const editor = editorRef.current;
        if (!editor) return false;

        if (event.key === "Tab" && editor.isActive("listItem")) {
          event.preventDefault();
          return event.shiftKey ? editor.commands.liftListItem("listItem") : editor.commands.sinkListItem("listItem");
        }

        if (event.key === "Tab") {
          event.preventDefault();
          return editor.commands.insertContent(event.shiftKey ? "\u00a0\u00a0" : "\u00a0\u00a0\u00a0\u00a0");
        }

        if (event.key === "Enter" && event.shiftKey) {
          event.preventDefault();
          return editor.commands.setHardBreak();
        }

        return false;
      },
      handlePaste: (_view, event) => {
        const files = Array.from(event.clipboardData?.files ?? []).filter((file) => file.type.startsWith("image/"));
        if (files.length === 0) return false;
        void insertImages(files);
        return true;
      },
      handleDrop: (_view, event) => {
        const files = Array.from(event.dataTransfer?.files ?? []).filter((file) => file.type.startsWith("image/"));
        if (files.length === 0) return false;
        void insertImages(files);
        return true;
      }
    },
    onUpdate: ({ editor }) => {
      const markdown = htmlToMarkdown(editor.getHTML());
      lastEmittedValueRef.current = markdown;
      onChange(markdown);
    }
  });

  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  useEffect(() => {
    if (!editor) return;

    const isNewDocument = lastLoadedDocumentKeyRef.current !== documentKey;
    const isExternalValueChange = value !== lastEmittedValueRef.current;

    if (!isNewDocument && !isExternalValueChange) {
      return;
    }

    lastLoadedDocumentKeyRef.current = documentKey;
    lastEmittedValueRef.current = value;
    editor.commands.setContent(markdownToHtml(value), { emitUpdate: false });
  }, [documentKey, editor, value]);

  if (!editor) {
    return <div className="answer-editor-shell p-4 text-sm text-slate-500">正在加载答案编辑器...</div>;
  }

  return (
    <div className="answer-editor-shell">
      <div className="answer-editor-toolbar">
        <button
          className={`editor-tool-button ${editor.isActive("bold") ? "editor-tool-button-active" : ""}`}
          type="button"
          onClick={() => editor.chain().focus().toggleBold().run()}
          title="加粗"
        >
          <Bold className="h-4 w-4" />
        </button>
        <button
          className="editor-tool-button"
          type="button"
          onClick={() => editor.chain().focus().setParagraph().run()}
          title="正文"
        >
          <Pilcrow className="h-4 w-4" />
        </button>
        <button
          className={`editor-tool-button ${editor.isActive("heading", { level: 1 }) ? "editor-tool-button-active" : ""}`}
          type="button"
          onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
          title="一级标题"
        >
          <Heading1 className="h-4 w-4" />
        </button>
        <button
          className={`editor-tool-button ${editor.isActive("heading", { level: 2 }) ? "editor-tool-button-active" : ""}`}
          type="button"
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          title="二级标题"
        >
          <Heading2 className="h-4 w-4" />
        </button>
        <button
          className={`editor-tool-button ${editor.isActive("heading", { level: 3 }) ? "editor-tool-button-active" : ""}`}
          type="button"
          onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
          title="三级标题"
        >
          <Heading3 className="h-4 w-4" />
        </button>
        <button
          className={`editor-tool-button ${editor.isActive("bulletList") ? "editor-tool-button-active" : ""}`}
          type="button"
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          title="分点列表"
        >
          <List className="h-4 w-4" />
        </button>
        <button
          className={`editor-tool-button ${editor.isActive("orderedList") ? "editor-tool-button-active" : ""}`}
          type="button"
          onClick={() => toggleOrderedListWithContinuation(editor)}
          title="编号列表"
        >
          <ListOrdered className="h-4 w-4" />
        </button>
        <button
          className="editor-tool-button"
          type="button"
          onClick={() => editor.chain().focus().sinkListItem("listItem").run()}
          disabled={!editor.can().sinkListItem("listItem")}
          title="列表降级"
        >
          <IndentIncrease className="h-4 w-4" />
        </button>
        <button
          className="editor-tool-button"
          type="button"
          onClick={() => editor.chain().focus().liftListItem("listItem").run()}
          disabled={!editor.can().liftListItem("listItem")}
          title="列表升级"
        >
          <IndentDecrease className="h-4 w-4" />
        </button>
        <div className="mx-0.5 h-5 w-px bg-slate-200" />
        <div className="flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-1.5 py-0.5">
          <Palette className="h-4 w-4 text-slate-500" />
          {colorOptions.map((color) => (
            <button
              key={color}
              className="h-4 w-4 rounded-full border border-white shadow ring-1 ring-slate-200"
              style={{ backgroundColor: color }}
              type="button"
              onClick={() => editor.chain().focus().setColor(color).run()}
              title={color}
            />
          ))}
        </div>
        <button
          className="editor-tool-button"
          type="button"
          onClick={() => editor.chain().focus().unsetColor().run()}
          title="清除颜色"
        >
          <RemoveFormatting className="h-4 w-4" />
        </button>
        <button
          className="editor-tool-button"
          type="button"
          disabled={isUploading}
          onClick={() => fileInputRef.current?.click()}
          title="插入图片"
        >
          <ImagePlus className="h-4 w-4" />
          <span>{isUploading ? "上传中" : "图片"}</span>
        </button>
        <input
          ref={fileInputRef}
          className="hidden"
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            void insertImages(files);
          }}
        />
      </div>
      <EditorContent className="answer-editor-scroll" editor={editor} />
    </div>
  );
}
