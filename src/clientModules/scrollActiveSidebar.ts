const scrollActiveSidebarItem = () => {
  window.setTimeout(() => {
    const sidebar = document.querySelector('.theme-doc-sidebar-menu');
    const activeLink = sidebar?.querySelector('.menu__link--active');

    if (!sidebar || !activeLink) {
      return;
    }

    activeLink.scrollIntoView({
      block: 'center',
      inline: 'nearest',
      behavior: 'auto',
    });
  }, 120);
};

if (typeof window !== 'undefined') {
  window.addEventListener('DOMContentLoaded', scrollActiveSidebarItem);
  window.addEventListener('popstate', scrollActiveSidebarItem);

  const originalPushState = window.history.pushState;
  window.history.pushState = function pushStateWithSidebarScroll(...args) {
    const result = originalPushState.apply(this, args);
    scrollActiveSidebarItem();
    return result;
  };

  const originalReplaceState = window.history.replaceState;
  window.history.replaceState = function replaceStateWithSidebarScroll(...args) {
    const result = originalReplaceState.apply(this, args);
    scrollActiveSidebarItem();
    return result;
  };
}
