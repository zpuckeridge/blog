import { Drawer } from "@base-ui/react/drawer";
import { Menu } from "@base-ui/react/menu";
import { lazy, Suspense, useEffect, useState } from "react";
import { RxHamburgerMenu, RxLockClosed } from "react-icons/rx";

import MenuThemeToggle from "@/components/menu-theme-toggle";
import SiteImage from "@/components/site-image";
import { ImageZoom } from "@/components/zoom-image";
import { menuItems } from "@/lib/menu-items";
import { isEditableTarget } from "@/lib/theme";
import { cn } from "@/lib/utils";

interface NavigationProps {
  avatarSrc: string;
  avatarZoomSrc: string;
  pathname: string;
}

const menuEase = "ease-[cubic-bezier(0.23,1,0.32,1)]";
const drawerEase = "ease-[cubic-bezier(0.32,0.72,0,1)]";
const drawerLinkClassName =
  "flex min-h-14 items-center justify-center border border-border px-3 text-center text-base text-muted-foreground active:bg-background active:text-foreground";
const mobileNavQuery = "(max-width: 767px)";
const desktopMenuQuery = "(min-width: 768px)";

const DesktopMenuPopup = lazy(() => import("./desktop-menu-popup"));

const isCurrentItem = (pathname: string, href: string) =>
  pathname === href || pathname.startsWith(`${href}/`);

const Navigation = ({
  avatarSrc,
  avatarZoomSrc,
  pathname,
}: NavigationProps) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [desktopMenuReady, setDesktopMenuReady] = useState(false);
  const isHome = pathname === "/";

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.repeat ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        (event.key !== "0" && event.key !== "m") ||
        isEditableTarget(event.target)
      ) {
        return;
      }

      event.preventDefault();
      // Capture runs before the menu typeahead, which would jump to Music.
      event.stopPropagation();

      if (window.matchMedia(mobileNavQuery).matches) {
        setDrawerOpen((open) => !open);
        return;
      }

      setDesktopMenuReady(true);
      setMenuOpen((open) => !open);
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  useEffect(() => {
    const media = window.matchMedia(mobileNavQuery);
    const onChange = () => {
      if (!media.matches) {
        setDrawerOpen(false);
      }
    };

    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const media = window.matchMedia(desktopMenuQuery);
    const enable = () => {
      if (media.matches) {
        setDesktopMenuReady(true);
      }
    };

    enable();
    media.addEventListener("change", enable);
    return () => media.removeEventListener("change", enable);
  }, []);
  const avatar = (
    <SiteImage
      alt="Zacchary Puckeridge"
      className="aspect-square size-6 object-cover"
      height={100}
      src={avatarSrc}
      width={100}
      zoomSrc={avatarZoomSrc}
    />
  );

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-lg items-center justify-between gap-3 px-6 pt-6 pb-10 sm:gap-4 lg:pt-20">
      {isHome ? (
        <div className="size-6 shrink-0">
          <ImageZoom>{avatar}</ImageZoom>
        </div>
      ) : (
        <a className="size-6 shrink-0" href="/">
          {avatar}
        </a>
      )}

      <nav aria-hidden={drawerOpen} aria-label="Site" className="max-md:hidden">
        <Menu.Root
          onOpenChange={(open) => {
            if (open) {
              setDesktopMenuReady(true);
            }
            setMenuOpen(open);
          }}
          open={menuOpen}
        >
          <Menu.Trigger
            aria-keyshortcuts="0"
            aria-label="Menu"
            className={cn(
              "hidden items-center px-1 text-muted-foreground transition-transform duration-150 hover:bg-muted focus-visible:bg-muted active:scale-[0.97] data-[popup-open]:bg-muted data-[popup-open]:text-foreground md:inline-flex",
              menuEase
            )}
          >
            <RxHamburgerMenu aria-hidden="true" className="size-4" />
          </Menu.Trigger>
          {desktopMenuReady ? (
            <Suspense fallback={null}>
              <DesktopMenuPopup pathname={pathname} />
            </Suspense>
          ) : null}
        </Menu.Root>
      </nav>
      <Drawer.Root
        onOpenChange={setDrawerOpen}
        open={drawerOpen}
        swipeDirection="down"
      >
        <Drawer.Trigger
          aria-keyshortcuts="0"
          className={cn(
            "fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-40 inline-flex -translate-x-1/2 items-center gap-2 border border-border bg-muted px-4 py-3 text-foreground text-sm transition-transform duration-150 active:scale-[0.97] md:hidden dark:bg-neutral-900",
            menuEase
          )}
        >
          <RxHamburgerMenu aria-hidden="true" className="size-4" />
          Menu
        </Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Backdrop
            className={cn(
              "fixed inset-0 bg-black/40 opacity-[calc(1-var(--drawer-swipe-progress))] transition-opacity duration-300 data-ending-style:opacity-0 data-starting-style:opacity-0 data-swiping:duration-0 data-ending-style:duration-[calc(var(--drawer-swipe-strength)*400ms)]",
              drawerEase
            )}
          />
          <Drawer.Viewport className="fixed inset-0 z-50 flex items-end">
            <Drawer.Popup
              className={cn(
                "-mb-12 w-full max-h-[calc(80vh+3rem)] touch-auto overflow-y-auto overscroll-contain border-t border-border bg-muted px-6 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px)+3rem)] text-foreground outline-hidden dark:bg-neutral-900",
                "[transform:translateY(var(--drawer-swipe-movement-y))] transition-transform duration-300 data-ending-style:[transform:translateY(calc(100%-3rem+2px))] data-starting-style:[transform:translateY(calc(100%-3rem+2px))] data-swiping:select-none data-swiping:duration-0 data-ending-style:duration-[calc(var(--drawer-swipe-strength)*400ms)]",
                drawerEase
              )}
            >
              <div
                aria-hidden="true"
                className="mx-auto mb-4 h-px w-10 bg-border"
              />
              <Drawer.Title className="sr-only">Menu</Drawer.Title>
              <nav
                aria-hidden={!drawerOpen}
                aria-label="Site"
                className="mx-auto grid w-full max-w-lg grid-cols-2 gap-2"
              >
                {menuItems.map((item) => {
                  const isActive = isCurrentItem(pathname, item.href);

                  return (
                    <a
                      aria-current={isActive ? "page" : undefined}
                      className={cn(
                        drawerLinkClassName,
                        isActive && "bg-background text-foreground"
                      )}
                      href={item.href}
                      key={item.href}
                    >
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
                    </a>
                  );
                })}
                <a className={drawerLinkClassName} href="mailto:hi@zacchary.me">
                  Email
                </a>
              </nav>
              <MenuThemeToggle
                className="mx-auto mt-4 inline-flex size-10 items-center justify-center border border-border outline-hidden"
                shortcutActive={drawerOpen}
              />
            </Drawer.Popup>
          </Drawer.Viewport>
        </Drawer.Portal>
      </Drawer.Root>
    </div>
  );
};

export default Navigation;
