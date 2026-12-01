// TipTap injects unlayered `.ProseMirror { word-wrap: break-word }`, which beats
// Tailwind's layered utilities on the root, so `wrap-anywhere` targets descendants.
export const EDITOR_CONTENT_CLASS =
	"prose prose-sm max-w-none min-w-0 break-words focus:outline-none min-h-[180px] p-3 text-sm [&_a]:wrap-anywhere [&_code]:wrap-anywhere [&_blockquote]:wrap-anywhere [&_blockquote]:border-l-2 [&_blockquote]:border-kumo-line [&_blockquote]:pl-3 [&_blockquote]:text-kumo-subtle [&_blockquote]:bg-kumo-tint [&_blockquote]:py-1 [&_blockquote]:my-2 [&_blockquote]:text-xs [&_blockquote]:rounded-r-sm";
