import type { ReactNode } from "react";
import { RxArrowTopRight } from "react-icons/rx";

import { linkClassNames } from "@/lib/link-with-icon-styles";
import type { LinkVariant } from "@/lib/link-with-icon-styles";
import { resolveSafeHref } from "@/lib/safe-href";
import { trimLinkChildren } from "@/lib/trim-link-children";
import { cn } from "@/lib/utils";

const LinkWithIcon = ({
  "aria-label": ariaLabel,
  className,
  href,
  children,
  variant = "highlighted",
}: {
  "aria-label"?: string;
  className?: string;
  href: string;
  children: ReactNode;
  variant?: LinkVariant;
}) => {
  const linkClassName = cn(linkClassNames[variant], className);
  const safeHref = resolveSafeHref(href);
  const content = trimLinkChildren(children);
  if (!safeHref) {
    return <span className={linkClassName}>{content}</span>;
  }

  return (
    <a
      aria-label={ariaLabel}
      className={linkClassName}
      href={safeHref.href}
      rel={safeHref.isExternal ? "noopener noreferrer" : undefined}
      target={safeHref.isExternal ? "_blank" : undefined}
    >
      {content}
      {safeHref.isExternal && variant === "offsite" ? (
        <RxArrowTopRight aria-hidden="true" className="size-[1cap] shrink-0" />
      ) : null}
      {safeHref.isExternal ? (
        <span className="sr-only"> (opens in a new tab)</span>
      ) : null}
    </a>
  );
};

export default LinkWithIcon;
