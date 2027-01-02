// 仅从当前产品页面的账号控件取身份。禁止扫描对话、文档、账号切换列表。
export function currentGoogleIdentity(origin, reveal, pageReveal) {
  // pageIdentity 传入 (origin, mask, reveal)，同时兼容直接调用 (origin, reveal)。
  if (typeof reveal === 'function') reveal = pageReveal;
  if (location.origin !== origin) return null;
  const values = new Set();
  const add = value => {
    if (typeof value !== 'string') return;
    for (const match of value.matchAll(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi))
      values.add(match[0].toLowerCase());
  };
  add(window.WIZ_global_data?.oPEP7c);
  for (const el of document.querySelectorAll(
    'a[href^="https://accounts.google.com/SignOutOptions"], [aria-label^="Google Account:"], [aria-label^="Google 账号"], [aria-label^="Google 帐号"], ms-account-menu button, ms-user-menu button, [data-test-id="account-menu-button"]'
  )) {
    if (!el.getClientRects().length || el.closest('[role="menu"],[role="listbox"],[contenteditable="true"]')) continue;
    for (const attr of ['aria-label', 'title', 'data-email']) add(el.getAttribute(attr));
  }
  if (values.size !== 1) return null;
  if (reveal) return [...values][0];
  const [user, domain] = [...values][0].split('@');
  return user.slice(0, user.length > 4 ? 2 : 1) + '•••' + (user.length > 3 ? user.slice(-2) : '') + '@' + domain;
}
