import { Menu } from "@base-ui/react/menu";
import { RxLockClosed } from "react-icons/rx";

import MenuThemeToggle, {
  isThemeShortcut,
  toggleResolvedTheme,
} from "@/components/menu-theme-toggle";
import { menuItems } from "@/lib/menu-items";
import { cn } from "@/lib/utils";

const menuEase = "ease-[cubic-bezier(0.23,1,0.32,1)]";

const isCurrentItem = (pathname: string, href: string) =>
  pathname === href || pathname.startsWith(`${href}/`);

const DesktopMenuPopup = ({ pathname }: { pathname: string }) => (
  <Menu.Portal>
    <Menu.Positioner align="end" className="z-50" sideOffset={6}>
      <Menu.Popup
        className={cn(
          "z-50 min-w-36 origin-(--transform-origin) bg-muted text-foreground text-sm outline-hidden dark:bg-neutral-900 dark:text-muted-foreground",
          "transition-[scale,opacity] duration-150 data-[instant]:transition-none data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0",
          menuEase
        )}
        onKeyDown={(event) => {
          if (isThemeShortcut(event)) {
            // Also stops the menu's typeahead jumping to "Timeline".
            event.preventDefault();
            event.preventBaseUIHandler();
            toggleResolvedTheme();
            return;
          }

          if (
            event.altKey ||
            event.ctrlKey ||
            event.metaKey ||
            event.shiftKey
          ) {
            return;
          }

          const index = Math.trunc(Number(event.key)) - 1;
          const item = menuItems[index];
          if (!Number.isInteger(index) || !item) {
            return;
          }

          event.preventDefault();
          window.location.assign(item.href);
        }}
      >
        {menuItems.map((item, index) => {
          const isActive = isCurrentItem(pathname, item.href);

          return (
            <Menu.LinkItem
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "flex items-baseline gap-2 px-3 py-1 outline-hidden select-none data-highlighted:bg-background data-highlighted:text-foreground",
                isActive && "text-foreground"
              )}
              href={item.href}
              key={item.href}
            >
              <span
                aria-hidden="true"
                className="w-3 shrink-0 tabular-nums text-muted-foreground"
              >
                {index + 1}
              </span>
              {item.label}
              {item.locked ? (
                <>
                  <RxLockClosed
                    aria-hidden="true"
                    className="ml-auto size-3 shrink-0 self-center"
                  />
                  <span className="sr-only">(password protected)</span>
                </>
              ) : null}
            </Menu.LinkItem>
          );
        })}
        <div className="border-border border-t">
          <MenuThemeToggle
            className="flex w-full items-baseline gap-2 px-3 py-1 text-left outline-hidden select-none [&:hover]:bg-background [&:hover]:text-foreground"
            iconClassName="ml-auto size-3 shrink-0 self-center"
          >
            <span
              aria-hidden="true"
              className="w-3 shrink-0 tabular-nums text-muted-foreground"
            >
              T
            </span>
            Theme
          </MenuThemeToggle>
        </div>
      </Menu.Popup>
    </Menu.Positioner>
  </Menu.Portal>
);

export default DesktopMenuPopup;
