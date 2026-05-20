import Color from "@tiptap/extension-color";
import Image from "@tiptap/extension-image";
import { TextStyle } from "@tiptap/extension-text-style";
import { Node, mergeAttributes } from "@tiptap/core";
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
  Quote,
  RemoveFormatting
} from "lucide-react";
import { marked } from "marked";
import { useEffect, useMemo, useRef, useState } from "react";
import TurndownService from "turndown";
import { uploadImage } from "./api";
import type { QA } from "./types";

const colorOptions = ["#111827", "#2563eb", "#16a34a", "#dc2626", "#9333ea", "#ea580c"];
const qaReferencePattern = /\{\{qa:(\d+)\}\}/g;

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

turndown.addRule("qaReference", {
  filter: (node) => node.nodeName === "DIV" && (node as HTMLElement).hasAttribute("data-qa-reference-id"),
  replacement: (_content, node) => {
    const referenceId = (node as HTMLElement).getAttribute("data-qa-reference-id");
    return referenceId ? `\n\n{{qa:${referenceId}}}\n\n` : "";
  }
});

marked.setOptions({
  breaks: true,
  gfm: true
});

const QAReference = Node.create({
  name: "qaReference",
  group: "block",
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      id: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-qa-reference-id"),
        renderHTML: (attributes) => ({ "data-qa-reference-id": attributes.id })
      },
      title: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-qa-reference-title") ?? "",
        renderHTML: (attributes) => ({ "data-qa-reference-title": attributes.title })
      },
      meta: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-qa-reference-meta") ?? "",
        renderHTML: (attributes) => ({ "data-qa-reference-meta": attributes.meta })
      },
      excerpt: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-qa-reference-excerpt") ?? "",
        renderHTML: (attributes) => ({ "data-qa-reference-excerpt": attributes.excerpt })
      },
      missing: {
        default: false,
        parseHTML: (element) => element.getAttribute("data-qa-reference-missing") === "true",
        renderHTML: (attributes) => (attributes.missing ? { "data-qa-reference-missing": "true" } : {})
      }
    };
  },

  parseHTML() {
    return [{ tag: "div[data-qa-reference-id]" }];
  },

  renderHTML({ HTMLAttributes }) {
    const id = String(HTMLAttributes["data-qa-reference-id"] ?? "");
    const title = String(HTMLAttributes["data-qa-reference-title"] ?? (id ? `引用问答 #${id}` : "引用问答"));
    const meta = String(HTMLAttributes["data-qa-reference-meta"] ?? "");
    const excerpt = String(HTMLAttributes["data-qa-reference-excerpt"] ?? "");
    const missing = HTMLAttributes["data-qa-reference-missing"] === "true";
    return [
      "div",
      mergeAttributes(HTMLAttributes, {
        class: `qa-reference-card${missing ? " qa-reference-card-missing" : ""}`,
        contenteditable: "false"
      }),
      ["div", { class: "qa-reference-card-label" }, missing ? "引用问答已删除" : "参考问答"],
      ["div", { class: "qa-reference-card-title" }, title],
      ["div", { class: "qa-reference-card-meta" }, meta || `#${id}`],
      ["div", { class: "qa-reference-card-excerpt" }, excerpt || (missing ? "这个引用仍会保留，重新选择问答后可替换。" : "点击跳转到这条问答。")]
    ];
  }
});

function markdownToHtml(markdown: string, qaLookup?: Map<number, QA>) {
  const referenceAwareMarkdown = qaLookup ? markdown.replace(qaReferencePattern, (_match, id: string) => qaReferenceToHtml(Number(id), qaLookup)) : markdown;
  return marked.parse(referenceAwareMarkdown || "", { async: false }) as string;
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

export function RichTextEditor(props: {
  value: string;
  documentKey: string;
  onChange: (value: string) => void;
  onStatus: (message: string) => void;
  loadingLabel?: string;
  referenceQAs?: QA[];
  currentQAId?: number | null;
  onOpenReference?: (id: number) => void;
}) {
  const {
    value,
    documentKey,
    onChange,
    onStatus,
    loadingLabel = "答案编辑器",
    referenceQAs,
    currentQAId,
    onOpenReference
  } = props;
  const qaReferenceLookup = useMemo(() => buildQaReferenceLookup(referenceQAs), [referenceQAs]);
  const canInsertQAReference = Boolean(referenceQAs && onOpenReference);
  const editorRef = useRef<Editor | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastEmittedValueRef = useRef(value);
  const lastLoadedDocumentKeyRef = useRef(documentKey);
  const [isUploading, setIsUploading] = useState(false);
  const [previewImage, setPreviewImage] = useState<{ src: string; alt: string } | null>(null);
  const [isFocused, setIsFocused] = useState(false);
  const [selectedImageSrc, setSelectedImageSrc] = useState<string | null>(null);
  const [isReferencePickerOpen, setIsReferencePickerOpen] = useState(false);
  const [referenceSearch, setReferenceSearch] = useState("");

  function clearSelectedImages() {
    const editor = editorRef.current;
    if (!editor) return;
    editor.view.dom.querySelectorAll(".answer-editor-image-selected").forEach((image) => {
      image.classList.remove("answer-editor-image-selected");
    });
  }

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

  function insertQAReference(reference: QA) {
    const editor = editorRef.current;
    if (!editor) return;

    const currentMarkdown = htmlToMarkdown(editor.getHTML());
    if (getReferencedIds(currentMarkdown).includes(reference.id)) {
      onStatus(`已引用过「${reference.question}」，本次仍继续插入。`);
    }

    editor
      .chain()
      .focus()
      .insertContent({
        type: "qaReference",
        attrs: {
          id: String(reference.id),
          title: reference.question,
          meta: [reference.direction?.name ?? "未分类", reference.project?.name ?? "未绑定项目", reference.difficulty].join(" · "),
          excerpt: summarizeMarkdown(reference.answer),
          missing: false
        }
      })
      .run();
    setIsReferencePickerOpen(false);
    setReferenceSearch("");
    onStatus(`已插入引用：${reference.question}`);
  }

  const referenceCandidates = (referenceQAs ?? [])
    .filter((qa) => qa.id !== currentQAId)
    .filter((qa) => {
      const keyword = referenceSearch.trim().toLowerCase();
      if (!keyword) return true;
      return [qa.question, qa.answer, qa.tags, qa.direction?.name ?? "", qa.project?.name ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(keyword);
    })
    .slice(0, 30);

  const editor = useEditor({
    extensions: [
      StarterKit,
      TextStyle,
      Color,
      QAReference,
      Image.configure({
        allowBase64: false,
        inline: false
      })
    ],
    content: markdownToHtml(value, qaReferenceLookup),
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
      },
      handleClick: (_view, _position, event) => {
        const referenceCard = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>("[data-qa-reference-id]") : null;
        if (referenceCard) {
          const referenceId = Number(referenceCard.dataset.qaReferenceId);
          if (Number.isFinite(referenceId) && onOpenReference) {
            setIsReferencePickerOpen(false);
            onOpenReference(referenceId);
          }
          return true;
        }

        if (!(event.target instanceof HTMLImageElement)) {
          clearSelectedImages();
          setSelectedImageSrc(null);
          return false;
        }
        clearSelectedImages();
        event.target.classList.add("answer-editor-image-selected");
        setSelectedImageSrc(event.target.src);
        setPreviewImage({ src: event.target.src, alt: event.target.alt || "图片预览" });
        return true;
      }
    },
    onUpdate: ({ editor }) => {
      const markdown = htmlToMarkdown(editor.getHTML());
      lastEmittedValueRef.current = markdown;
      onChange(markdown);
    },
    onFocus: () => {
      setIsFocused(true);
    },
    onBlur: () => {
      setIsFocused(false);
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
    editor.commands.setContent(markdownToHtml(value, qaReferenceLookup), { emitUpdate: false });
    if (isNewDocument) {
      clearSelectedImages();
      setSelectedImageSrc(null);
      setPreviewImage(null);
      setIsReferencePickerOpen(false);
      setReferenceSearch("");
    }
  }, [documentKey, editor, qaReferenceLookup, value]);

  useEffect(() => {
    if (!previewImage) return;

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setPreviewImage(null);
      }
    }

    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [previewImage]);

  if (!editor) {
    return <div className="answer-editor-shell p-4 text-sm text-slate-500">正在加载{loadingLabel}...</div>;
  }

  return (
    <>
      <div className={`answer-editor-shell ${isFocused ? "answer-editor-shell-active" : ""}`}>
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
        {canInsertQAReference && (
          <button
            className={`editor-tool-button ${isReferencePickerOpen ? "editor-tool-button-active" : ""}`}
            type="button"
            onClick={() => setIsReferencePickerOpen((isOpen) => !isOpen)}
            title="引用问答"
          >
            <Quote className="h-4 w-4" />
            <span>引用</span>
          </button>
        )}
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
        {canInsertQAReference && isReferencePickerOpen && (
          <div className="qa-reference-picker">
            <div className="flex items-center gap-2">
              <input
                className="qa-reference-search"
                autoComplete="off"
                placeholder="搜索问题、答案、标签、方向或项目"
                value={referenceSearch}
                onChange={(event) => setReferenceSearch(event.target.value)}
              />
              <button className="compact-button h-8 px-2 text-xs" type="button" onClick={() => setIsReferencePickerOpen(false)}>
                关闭
              </button>
            </div>
            <div className="qa-reference-options">
              {referenceCandidates.map((qa) => (
                <button key={qa.id} className="qa-reference-option" type="button" onClick={() => insertQAReference(qa)}>
                  <span className="qa-reference-option-title">{qa.question}</span>
                  <span className="qa-reference-option-meta">
                    #{qa.id} · {qa.direction?.name ?? "未分类"} · {qa.project?.name ?? "未绑定项目"} · {qa.difficulty}
                  </span>
                  <span className="qa-reference-option-excerpt">{summarizeMarkdown(qa.answer)}</span>
                </button>
              ))}
              {referenceCandidates.length === 0 && (
                <div className="rounded-md border border-dashed border-slate-200 p-3 text-center text-xs text-slate-500">
                  没有可引用的问答
                </div>
              )}
            </div>
          </div>
        )}
        <EditorContent className="answer-editor-scroll" editor={editor} />
      </div>
      {previewImage && (
        <div className="image-preview-backdrop" role="dialog" aria-modal="true" aria-label="图片预览" onClick={() => setPreviewImage(null)}>
          <button className="image-preview-close" type="button" onClick={() => setPreviewImage(null)}>
            关闭
          </button>
          <img className="image-preview-content" src={previewImage.src} alt={previewImage.alt} onClick={(event) => event.stopPropagation()} />
        </div>
      )}
    </>
  );
}

function qaReferenceToHtml(referenceId: number, qaLookup: Map<number, QA>) {
  const reference = qaLookup.get(referenceId);
  const title = reference?.question ?? `引用问答已删除 #${referenceId}`;
  const meta = reference
    ? [reference.direction?.name ?? "未分类", reference.project?.name ?? "未绑定项目", reference.difficulty].filter(Boolean).join(" · ")
    : `#${referenceId}`;
  const excerpt = reference ? summarizeMarkdown(reference.answer) : "这个引用指向的问答已不存在。";
  return `<div data-qa-reference-id="${referenceId}" data-qa-reference-title="${escapeHtml(title)}" data-qa-reference-meta="${escapeHtml(meta)}" data-qa-reference-excerpt="${escapeHtml(excerpt)}"${reference ? "" : ' data-qa-reference-missing="true"'}></div>`;
}

function summarizeMarkdown(markdown: string) {
  const text = markdown
    .replace(qaReferencePattern, "")
    .replace(/!\[[^\]]*]\([^)]+\)/g, "")
    .replace(/\[[^\]]+]\([^)]+\)/g, "$1")
    .replace(/[`*_>#-]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > 96 ? `${text.slice(0, 96)}...` : text || "暂无答案内容";
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildQaReferenceLookup(referenceQAs?: QA[]) {
  if (!referenceQAs) return undefined;
  return new Map(referenceQAs.map((qa) => [qa.id, qa]));
}

function getReferencedIds(markdown: string) {
  return [...markdown.matchAll(qaReferencePattern)].map((match) => Number(match[1]));
}

export function AnswerEditor(props: {
  value: string;
  documentKey: string;
  onChange: (value: string) => void;
  onStatus: (message: string) => void;
  referenceQAs?: QA[];
  currentQAId?: number | null;
  onOpenReference?: (id: number) => void;
}) {
  return <RichTextEditor {...props} loadingLabel="答案编辑器" />;
}
