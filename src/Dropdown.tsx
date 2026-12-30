import { Select } from '@base-ui/react/select'
import { Check, ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'

export type Entry = { value: string; label: string; icon?: ReactNode; note?: string }
type Props = {
  label: string
  value: string
  items: Entry[]
  onChange: (value: string) => void
  disabled?: boolean
  compact?: boolean
  iconOnly?: ReactNode
  className?: string
  side?: 'top' | 'bottom'
}

export function Dropdown({
  label,
  value,
  items,
  onChange,
  disabled,
  compact,
  iconOnly,
  className = '',
  side = 'bottom',
}: Props) {
  const current = items.find((item) => item.value === value) ?? items[0]
  if (!current) return null
  return (
    <Select.Root<string>
      disabled={disabled}
      items={items}
      modal={false}
      value={current.value}
      onValueChange={(next) => {
        if (next !== null) onChange(next)
      }}
    >
      <Select.Trigger
        className={'dropTrigger ' + className + (compact ? ' compactDrop' : '')}
        aria-label={label}
        data-tip={iconOnly ? label : current.label}
      >
        {iconOnly ?? (
          <>
            {current.icon}
            <span className="dropLabel">{current.label}</span>
            <ChevronDown className="dropArrow" size={14} />
          </>
        )}
      </Select.Trigger>
      <Select.Portal container={(document.fullscreenElement as HTMLElement | null) ?? undefined}>
        <Select.Positioner
          className="dropPosition"
          alignItemWithTrigger={false}
          align="end"
          side={side}
          sideOffset={6}
          collisionPadding={{ top: 56, bottom: 10, left: 10, right: 10 }}
        >
          <Select.Popup className={'dropPopup' + (compact ? ' compactDrop' : '')} aria-label={label}>
            <Select.List className="dropList">
              {items.map((item) => (
                <Select.Item key={item.value} value={item.value} label={item.label} className="dropItem">
                  {item.icon}
                  <Select.ItemText className="dropText" data-tip={item.label}>
                    {item.label}
                  </Select.ItemText>
                  {item.note && <small>{item.note}</small>}
                  <Select.ItemIndicator className="dropCheck">
                    <Check size={15} />
                  </Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  )
}
