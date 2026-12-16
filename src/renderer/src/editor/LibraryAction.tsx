/** Großer, weicher Knopf oben in der Bibliothek („Videos importieren“, „Text einfügen“) */
export function LibraryAction(props: { onClick: () => void; title?: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={props.onClick}
      title={props.title}
      className="flex h-10 shrink-0 items-center justify-center gap-2 rounded-full bg-accent/14 text-[13px] font-semibold text-accent-hover transition-colors duration-200 hover:bg-accent/22"
    >
      {props.children}
    </button>
  )
}
