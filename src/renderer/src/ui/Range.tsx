import type { ComponentPropsWithoutRef, CSSProperties } from 'react'

type RangeProps = Omit<ComponentPropsWithoutRef<'input'>, 'type' | 'min' | 'max' | 'value'> & {
  min: number
  max: number
  value: number
}

/** Der echte Bereichsregler behält Tastatur, Maussteuerung und Kontextmenü. */
export function Range({ min, max, value, style, ...props }: RangeProps): React.JSX.Element {
  const ratio = max > min ? Math.max(0, Math.min(1, (value - min) / (max - min))) : 0
  return <input {...props} type="range" min={min} max={max} value={value}
    style={{ ...style, '--range-progress': ratio } as CSSProperties} />
}
