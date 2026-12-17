import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useWorkspacePortal } from '../api';
import { createPortal } from 'react-dom';

export type MultiSelectOption = {
  value: string
  label: string
  description?: string
}

type SearchableMultiSelectProps = {
  options: MultiSelectOption[]
  value: string[]
  onChange: (value: string[]) => void
  placeholder: string
  searchPlaceholder?: string
  emptyText?: string
  disabled?: boolean
  ariaLabel?: string
}

export function SearchableMultiSelect({
  options,
  value,
  onChange,
  placeholder,
  searchPlaceholder = 'Search…',
  emptyText = 'No matching options.',
  disabled = false,
  ariaLabel,
}: SearchableMultiSelectProps) {
  const portal = useWorkspacePortal();
  const rootRef = useRef<HTMLDivElement>(null)
  const controlRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [menuPosition, setMenuPosition] = useState<CSSProperties>({})
  const [search, setSearch] = useState('')
  const selected = useMemo(() => new Set(value), [value])
  const selectedOptions = useMemo(
    () => value.map(item => options.find(option => option.value === item)).filter((option): option is MultiSelectOption => Boolean(option)),
    [options, value],
  )
  const filteredOptions = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return options
    return options.filter(option => `${option.label} ${option.description || ''}`.toLowerCase().includes(query))
  }, [options, search])

  useEffect(() => {
    if (!open) return
    const closeOutside = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.composedPath()[0] as Node) && !menuRef.current?.contains(event.composedPath()[0] as Node)) setOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        setOpen(false)
        controlRef.current?.focus()
      }
    }
    const closeForViewportChange = (event: Event) => {
      if (event.composedPath()[0] instanceof Node && menuRef.current?.contains(event.composedPath()[0] as Node)) return
      positionMenu()
    }
    document.addEventListener('mousedown', closeOutside)
    document.addEventListener('keydown', closeOnEscape)
    window.addEventListener('resize', closeForViewportChange)
    window.addEventListener('scroll', closeForViewportChange, true)
    const focusTimer = window.setTimeout(() => searchRef.current?.focus({ preventScroll: true }), 0)
    return () => {
      window.clearTimeout(focusTimer)
      document.removeEventListener('mousedown', closeOutside)
      document.removeEventListener('keydown', closeOnEscape)
      window.removeEventListener('resize', closeForViewportChange)
      window.removeEventListener('scroll', closeForViewportChange, true)
    }
  }, [open])

  useEffect(() => {
    if (disabled) setOpen(false)
  }, [disabled])
  function positionMenu() {
    const rect = controlRef.current?.getBoundingClientRect()
    if (rect) {
      const spaceBelow = window.innerHeight - rect.bottom - 12
      const spaceAbove = rect.top - 12
      const openUpward = spaceBelow < 340 && spaceAbove > spaceBelow
      setMenuPosition({
        position: 'fixed',
        zIndex: 1000,
        left: rect.left,
        width: rect.width,
        maxHeight: Math.max(180, Math.min(380, openUpward ? spaceAbove : spaceBelow)),
        ...(openUpward ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.bottom + 6 }),
      })
    }
  }
  function toggleOpen() {
    if (disabled) return
    if (!open) positionMenu()
    setOpen(current => !current)
  }

  function toggle(optionValue: string) {
    if (disabled) return
    onChange(selected.has(optionValue) ? value.filter(item => item !== optionValue) : [...value, optionValue])
  }

  function selectFiltered() {
    if (disabled) return
    onChange(Array.from(new Set([...value, ...filteredOptions.map(option => option.value)])))
  }

  return (
    <div className="searchMultiSelect" ref={rootRef}>
      <button
        ref={controlRef}
        className="searchMultiSelectControl"
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={toggleOpen}
      >
        <span className={selectedOptions.length ? 'searchMultiSelectValue' : 'searchMultiSelectPlaceholder'}>
          {selectedOptions.length ? (
            <>
              {selectedOptions.slice(0, 2).map(option => (
                <span className="searchMultiSelectChip" key={option.value}>
                  {option.label}
                </span>
              ))}
              {selectedOptions.length > 2 ? <span className="searchMultiSelectCount">+{selectedOptions.length - 2} more</span> : null}
            </>
          ) : (
            placeholder
          )}
        </span>
        <span className="searchMultiSelectCaret" aria-hidden="true">
          ⌄
        </span>
      </button>

      {open
        ? createPortal(
            <div className="searchMultiSelectPortal" ref={menuRef} style={menuPosition}>
              <div className="searchMultiSelectMenu">
                <div className="searchMultiSelectSearchRow">
                  <input
                    ref={searchRef}
                    type="search"
                    value={search}
                    placeholder={searchPlaceholder}
                    onChange={event => setSearch(event.target.value)}
                  />
                </div>
                <div className="searchMultiSelectActions">
                  <span>
                    {value.length} selected · {options.length} available
                  </span>
                  <div>
                    <button type="button" onClick={selectFiltered} disabled={!filteredOptions.length}>
                      Select shown
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!disabled) onChange([])
                      }}
                      disabled={!value.length}
                    >
                      Clear
                    </button>
                  </div>
                </div>
                <div className="searchMultiSelectOptions" role="listbox" aria-label={ariaLabel} aria-multiselectable="true">
                  {filteredOptions.map(option => (
                    <button
                      className={`searchMultiSelectOption${selected.has(option.value) ? ' selected' : ''}`}
                      type="button"
                      role="option"
                      aria-selected={selected.has(option.value)}
                      key={option.value}
                      onClick={() => toggle(option.value)}
                    >
                      <span className="searchMultiSelectCheck" aria-hidden="true">
                        {selected.has(option.value) ? '✓' : ''}
                      </span>
                      <span className="searchMultiSelectOptionText">
                        <strong>{option.label}</strong>
                        {option.description ? <small>{option.description}</small> : null}
                      </span>
                    </button>
                  ))}
                  {!filteredOptions.length ? <div className="searchMultiSelectEmpty">{emptyText}</div> : null}
                </div>
              </div>
            </div>,
            portal,
          )
        : null}
    </div>
  )
}
