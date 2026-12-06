import type { SVGProps } from 'react';
import { iconClass, iconMarkup, type IconRole } from '../dial-icon';

/** One of the panel's IconMCP icons (src/dial-icon.ts), for the React adapter. */
export function DialIcon({ name, className, ...props }: { name: IconRole } & Omit<SVGProps<SVGSVGElement>, 'children' | 'name'>) {
  return (
    <svg
      className={iconClass(className)}
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
      data-icon={name}
      {...props}
      dangerouslySetInnerHTML={{ __html: iconMarkup(name) }}
    />
  );
}
