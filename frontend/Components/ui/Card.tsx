import { ReactNode } from "react";

type CardProps = {
  children: ReactNode;
  className?: string;
  id?: string;
};

export default function Card({
  children,
  className = "",
  id,
}: CardProps) {
  return (
    <div
      id={id}
      className={[
        "ui-card rounded-2xl",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {children}
    </div>
  );
}
