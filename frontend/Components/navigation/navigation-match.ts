// Match only actual route segments, not a department query string or a sibling prefix.
export function isLinkActive(pathname: string, href: string) {
  const target = href.split("?")[0];
  if (target === "/" || target === "/administration/finance") return pathname === target;
  return pathname === target || pathname.startsWith(`${target}/`);
}

export function bestNavigationHref(pathname: string, hrefs: string[]): string | null {
  return hrefs.filter(href => isLinkActive(pathname, href))
    .sort((a, b) => b.split("?")[0].length - a.split("?")[0].length)[0] ?? null;
}
