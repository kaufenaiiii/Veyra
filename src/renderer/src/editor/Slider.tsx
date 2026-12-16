import { Range } from '../ui/Range'
import { rangeMenu } from '../ui/ContextMenu'
/** Regler mit Beschriftung und Wert. Doppelklick setzt auf `resetTo` zurück. */
export function Slider(props: {
  label: string
  value: number
  min: number
  max: number
  step: number
  unit: string
  digits?: number
  resetTo?: number
  hint?: string
  onChange: (v: number) => void
}): React.JSX.Element {
  const digits = props.digits ?? (props.step < 1 ? 1 : 0)
  return (
    <label className="flex flex-col gap-2" title={props.hint}
      onContextMenu={(e) => rangeMenu(e, props.label + (props.unit ? ' (' + props.unit + ')' : ''), props.value, props.min, props.max, props.step, props.resetTo, props.onChange)}>
      <div className="flex justify-between text-[13px]">
        <span>{props.label}</span>
        <span className="text-muted tabular-nums">
          {props.value.toFixed(digits).replace('.', ',')} {props.unit}
        </span>
      </div>
      <Range
        className="h-5 w-full"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
        onDoubleClick={() => props.resetTo !== undefined && props.onChange(props.resetTo)}
      />
    </label>
  )
}

/** Farbwähler mit Beschriftung und Hex-Wert. */
export function ColorField(props: { label: string; value: string; onChange: (c: string) => void }): React.JSX.Element {
  return (
    <label className="flex items-center gap-2 text-xs">
      <input type="color" value={props.value} onChange={(e) => props.onChange(e.target.value)} className="h-6 w-9 cursor-pointer rounded border border-border bg-transparent p-0" />
      <span className="flex-1">{props.label}</span>
      <span className="font-mono text-muted">{props.value.toUpperCase()}</span>
    </label>
  )
}
