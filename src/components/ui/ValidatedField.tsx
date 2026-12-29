import type { ReactNode } from "react";

export interface FieldControlProps {
  id: string;
  "data-validation-field": string | undefined;
  "aria-invalid": boolean | undefined;
  "aria-describedby": string | undefined;
  className: string;
}

interface ValidatedFieldProps {
  id: string;
  field?: string;
  label: string;
  error?: string;
  className: string;
  labelClassName?: string;
  invalidClassName?: string;
  children: (props: FieldControlProps) => ReactNode;
}

export function ValidatedField({
  id,
  field,
  label,
  error,
  className,
  labelClassName,
  invalidClassName = "border-red-500 focus:border-red-500",
  children,
}: ValidatedFieldProps) {
  const errorId = `${id}-error`;
  const controlProps: FieldControlProps = {
    id,
    "data-validation-field": field,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? errorId : undefined,
    className: `${className}${error && invalidClassName ? ` ${invalidClassName}` : ""}`,
  };

  return (
    <div>
      <label
        htmlFor={id}
        className={
          labelClassName ??
          "font-body text-[11px] text-on-surface-variant/60 uppercase tracking-[0.12em] font-semibold block mb-1.5"
        }
      >
        {label}
      </label>
      {children(controlProps)}
      {error && (
        <p id={errorId} className="font-body text-[11px] text-error mt-1">
          {error}
        </p>
      )}
    </div>
  );
}
