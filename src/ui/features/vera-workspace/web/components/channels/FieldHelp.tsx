import { useId } from 'react';

type HelpTooltipProps = {
  content: string;
  label?: string;
  className?: string;
};

export function HelpTooltip({ content, label = 'More information', className = '' }: HelpTooltipProps) {
  const tooltipId = useId();
  return (
    <span
      className={`fieldHelp${className ? ` ${className}` : ''}`}
      tabIndex={0}
      aria-label={label}
      aria-describedby={tooltipId}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.focus();
      }}
    >
      <span className="fieldHelpIcon" aria-hidden="true">i</span>
      <span className="fieldHelpTooltip" id={tooltipId} role="tooltip">{content}</span>
    </span>
  );
}

type FieldLabelProps = {
  children: string;
  help: string;
  required?: boolean;
};

export function FieldLabel({ children, help, required = false }: FieldLabelProps) {
  return (
    <span className="fieldLabelText">
      <span>{children}{required ? ' *' : ''}</span>
      <HelpTooltip content={help} label={`About ${children}`} />
    </span>
  );
}
