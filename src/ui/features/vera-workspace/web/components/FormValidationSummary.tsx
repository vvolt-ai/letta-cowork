type FormValidationSummaryProps = {
  errors: string[];
  title?: string;
};

export function FormValidationSummary({ errors, title = 'Check the highlighted form details' }: FormValidationSummaryProps) {
  if (!errors.length) return null;

  return (
    <div className="formValidationSummary" role="alert" aria-live="assertive">
      <strong>{title}</strong>
      <ul>
        {errors.map((error, index) => <li key={`${index}-${error}`}>{error}</li>)}
      </ul>
    </div>
  );
}
