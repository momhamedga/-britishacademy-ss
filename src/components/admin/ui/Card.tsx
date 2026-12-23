import type { ReactNode } from "react";

export interface CardProps {
  title?: string;
  description?: string;
  action?: ReactNode;
  children?: ReactNode;
  className?: string;
}

export default function Card({
  title,
  description,
  action,
  children,
  className = "",
}: CardProps) {
  const hasHeader = Boolean(title || description || action);

  return (
    <section
      className={[
        "bg-white rounded-ba-md border border-ba-border shadow-ba-sm p-6",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {hasHeader && (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex flex-col gap-1 min-w-0">
            {title && <h2 className="ba-title text-ba-text">{title}</h2>}
            {description && (
              <p className="ba-body text-ba-text-muted">{description}</p>
            )}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      {children && <div className={hasHeader ? "mt-6" : ""}>{children}</div>}
    </section>
  );
}
