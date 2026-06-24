import React, { useEffect } from 'react';
import { useEditor, EditorContent, BubbleMenu } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import { Bold, Italic, Strikethrough, Quote } from 'lucide-react';

export default function RichTextEditor({ value, onChange, placeholder = '輸入內容...', disabled = false, minHeight = '120px' }) {
  const editor = useEditor({
    extensions: [
      StarterKit,
      Placeholder.configure({ placeholder }),
    ],
    content: value,
    editable: !disabled,
    onUpdate: ({ editor }) => {
      onChange(editor.getHTML());
    },
    editorProps: {
      attributes: {
        class: 'prose prose-lg max-w-none w-full bg-stone-50/50 px-6 py-6 font-headline text-[1.3125rem] italic leading-[1.88] tracking-[0.02em] text-stone-900 opacity-95 shadow-sm transition-all focus:outline-none dark:prose-invert dark:bg-stone-900/30 dark:text-stone-200 rounded-2xl border border-stone-200 focus:border-emerald-500/30 dark:border-stone-800 sm:text-[1.375rem]',
        style: `min-height: ${minHeight};`,
      },
    },
  });

  useEffect(() => {
    if (editor && value !== editor.getHTML()) {
      editor.commands.setContent(value, false);
    }
  }, [value, editor]);

  useEffect(() => {
    if (editor && editor.isEditable === disabled) {
      editor.setEditable(!disabled);
    }
  }, [disabled, editor]);

  if (!editor) return null;

  return (
    <div className="relative w-full tiptap-wrapper">
      <BubbleMenu editor={editor} tippyOptions={{ duration: 100 }} className="flex bg-white dark:bg-stone-800 shadow-lg border border-stone-200 dark:border-stone-700 rounded-lg overflow-hidden">
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleBold().run()}
          className={`p-2 transition-colors ${editor.isActive('bold') ? 'bg-stone-100 dark:bg-stone-700 text-stone-900 dark:text-gray-100' : 'text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-700'}`}
        >
          <Bold size={14} />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleItalic().run()}
          className={`p-2 transition-colors ${editor.isActive('italic') ? 'bg-stone-100 dark:bg-stone-700 text-stone-900 dark:text-gray-100' : 'text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-700'}`}
        >
          <Italic size={14} />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleStrike().run()}
          className={`p-2 transition-colors ${editor.isActive('strike') ? 'bg-stone-100 dark:bg-stone-700 text-stone-900 dark:text-gray-100' : 'text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-700'}`}
        >
          <Strikethrough size={14} />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
          className={`p-2 transition-colors ${editor.isActive('blockquote') ? 'bg-stone-100 dark:bg-stone-700 text-stone-900 dark:text-gray-100' : 'text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-700'}`}
        >
          <Quote size={14} />
        </button>
      </BubbleMenu>
      <EditorContent editor={editor} className="w-full [&_.ProseMirror]:outline-none" />
    </div>
  );
}
