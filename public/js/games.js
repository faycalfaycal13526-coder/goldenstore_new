// Games page — same Play-style layout as the apps page, restricted to type=game.
(function () {
  const S = window.Store;
  const { el, ico, api, getQuery, t } = S;
  /* Cached-list wrapper (see store.js): a list already on the phone is painted
     before the network is touched. Falls back to a plain fetch if this build of
     store.js is older than this file. */
  const apiList = typeof S.apiList === 'function' ? S.apiList : S.api;
  const root = document.getElementById('root');

  S.bottomNav('games');

  const TOP_TABS = [
    { key: 'foryou', label: 'محتوى يهمّك' },
    { key: 'top', label: 'الأكثر رواجًا' },
    { key: 'rated', label: 'الأعلى تقييماً' },
    { key: 'new', label: 'الجديد والمحدّث' },
    { key: 'categories', label: 'الفئات' },
  ];

  const PAGE_URL = '/games';

  S.ready((user) => {
    root.innerHTML = '';
    root.append(S.topbarSearch(user));

    /* Round 42 (owner again: «في صفحة التطبيقات والألعاب عدل الرابط الذي في
       الفوق»): every top tab now has ONE real, shareable URL — /games?tab=top —
       and the legacy #top form still works, so an old shared link keeps
       opening the right tab after a reload. */
    const tabUrl = (key) => (key === 'foryou' ? PAGE_URL : `${PAGE_URL}?tab=${key}`);
    let topTab = (function () {
      let raw = '';
      try { raw = new URLSearchParams(location.search).get('tab') || ''; } catch (e) { raw = ''; }
      if (!TOP_TABS.some((x) => x.key === raw)) raw = String(location.hash || '').replace(/^#/, '');
      return TOP_TABS.some((x) => x.key === raw) ? raw : 'foryou';
    })();
    const tabsBar = el('div', { class: 'tabs' });
    const content = el('div', { class: 'content' });

    function renderTabs() {
      tabsBar.innerHTML = '';
      TOP_TABS.forEach((t_item) => {
        /* Round 41: the top tab is a real link to /games (copyable, openable in
           a new tab); a plain tap still switches it in place. */
        const isCurrent = t_item.key === topTab;
        tabsBar.append(el('a', {
          class: `tab ${isCurrent ? 'active' : ''}`,
          href: tabUrl(t_item.key),
          role: 'tab',
          'aria-selected': isCurrent ? 'true' : 'false',
          'aria-label': t(t_item.label),
          'data-tab': t_item.key,
          onclick: (ev) => {
            if (ev && (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.button === 1)) return;
            ev.preventDefault();
            if (topTab !== t_item.key) {
              topTab = t_item.key;
              try { history.replaceState(null, '', tabUrl(t_item.key)); } catch (e) {}
              renderTabs(); renderContent();
            }
          },
        }, t(t_item.label)));
      });
    }

    window.addEventListener('popstate', () => {
      let raw = '';
      try { raw = new URLSearchParams(location.search).get('tab') || ''; } catch (e) { raw = ''; }
      if (!TOP_TABS.some((x) => x.key === raw)) raw = 'foryou';
      if (raw !== topTab) { topTab = raw; renderTabs(); renderContent(); }
    });
    root.append(tabsBar, content);
    renderTabs();
    renderContent();

    function baseQuery() { return 'type=game'; }
    function filt(apps) { return apps || []; }

    function q(params) {
      const base = baseQuery();
      return `/api/apps?${base ? base + '&' : ''}${params}`;
    }

    /* «الألعاب» was the worst page in the APK: the source of these screenshots.
       `content` stayed long and empty, so the whole screen was one huge grey
       block, and the tab bar disappeared while it loaded. The skeleton is now
       capped to something that looks like a real page, and the tab bar is never
       removed. */
    async function renderContent() {
      content.innerHTML = '';
      content.append((topTab === 'categories' || topTab === 'new') ? S.skeletonList() : S.skeletonHome());
      try {
        if (topTab === 'categories') return renderCategories();
        if (topTab === 'new') return renderNewUpdated();
        if (topTab === 'top') return renderTop();
        if (topTab === 'rated') return renderTopRated();
        return renderForYou();
      } catch (err) {
        content.innerHTML = '';
        content.append(S.errorState(err));
      }
    }

    /* One draw routine, so the cached copy and the fresh copy look identical. */
    function paintForYou(list) {
      const recentApps = filt(list.recent && list.recent.apps);
      const popularApps = filt(list.popular && list.popular.apps);
      const topApps = filt(list.top && list.top.apps);

      // Build a single deduplicated pool of ALL games
      const seenAll = new Set();
      const allApps = [];
      [...recentApps, ...popularApps, ...topApps].forEach((a) => {
        if (!a || seenAll.has(a.slug)) return;
        seenAll.add(a.slug);
        allApps.push(a);
      });

      if (!allApps.length) {
        content.append(S.emptyState(t('لا توجد ألعاب بعد'), t('ستظهر هنا ألعاب المتجر فور إضافتها من لوحة الإدارة.'), 'gamepad'));
        return;
      }

      // Editors' choice carousel
      const carouselApps = pickCarousel(allApps).slice(0, 6);
      if (carouselApps.length) content.append(S.featureCarousel(carouselApps));

      // Track which slugs are shown in browsable sections to avoid duplication
      const usedSlugs = new Set();

      // Recommended poster row. The chevron at the end of its header opens the
      // full, endlessly scrolling list (/more).
      const recommended = (popularApps.length ? popularApps : recentApps).slice(0, 8);
      if (recommended.length) {
        content.append(posterSection(t('ألعاب موصى بها'), recommended, '/more?section=recommended&type=game'));
        recommended.forEach((a) => usedSlugs.add(a.slug));
      }

      // Full catalog with grid/list toggle — exactly like the apps page
      const leftover = allApps.filter((a) => !usedSlugs.has(a.slug));
      const inRecommended = allApps.filter((a) => usedSlugs.has(a.slug));
      const others = [...inRecommended, ...leftover];
      if (others.length) content.append(toggleSection('', others));
    }

    async function renderForYou() {
      const KEYS = [q('sort=recent&limit=60'), q('sort=popular&limit=30'), q('sort=rating&limit=30')];
      // 1) whatever this phone already knows — drawn now, in this same frame
      let painted = false;
      const warm = S.readCachedList || S.readListCacheAt;
      if (topTab === 'foryou' && typeof warm === 'function') {
        try {
          const a = warm(KEYS[0]); const b = warm(KEYS[1]); const c = warm(KEYS[2]);
          if (a && a.apps) {
            content.innerHTML = '';
            paintForYou({ recent: a, popular: b, top: c });
            painted = true;
          }
        } catch (e) { /* nothing cached yet */ }
      }
      // 2) the real answer
      const [recent, popular, top] = await Promise.all([
        apiList(KEYS[0]).catch(() => ({ apps: [] })),
        apiList(KEYS[1]).catch(() => ({ apps: [] })),
        apiList(KEYS[2]).catch(() => ({ apps: [] })),
      ]);
      if (topTab !== 'foryou') return;                       // the user switched tab meanwhile
      if (painted && !(recent.apps || []).length) return;    // network failed: the cached page stays
      content.innerHTML = '';
      paintForYou({ recent, popular, top });
    }

    async function renderTop() {
      const res = await apiList(q('sort=popular&limit=60'));
      const apps = filt(res.apps).slice(0, 50);
      content.innerHTML = '';
      if (!apps.length) { content.append(S.emptyState(t('لا توجد ألعاب بعد'), null, 'gamepad')); return; }
      content.append(rankedList(apps));
    }

    async function renderTopRated() {
      const res = await apiList(q('sort=rating&limit=60'));
      const apps = filt(res.apps).filter((a) => S.ratingCountOf(a) > 0).slice(0, 50);
      content.innerHTML = '';
      if (!apps.length) { content.append(S.emptyState(t('لا توجد ألعاب مقيّمة بعد'), t('قيّم الألعاب لتظهر هنا الأعلى تقييماً.'), 'gamepad')); return; }
      content.append(rankedList(apps));
    }

    // «الجديد والمحدّث» — نفس تبويب التطبيقات، لكن محصور على type=game.
    // يعرض أحدث الألعاب + those whose updated_at is newer than created_at،
    // مع شريط «وصل حديثاً / تم تحديثه» ورابط عرض المزيد الخاص بالألعاب.
    async function renderNewUpdated() {
      const res = await apiList(q('sort=recent&limit=60'));
      const apps = filt(res.apps).slice(0, 24);
      content.innerHTML = '';
      if (!apps.length) {
        content.append(S.emptyState(t('لا توجد ألعاب جديدة بعد'),
          t('اكتشف ما وصل حديثاً إلى المتجر'), 'gamepad'));
        return;
      }
      const head = el('div', { class: 'section-head gs-new-section-head' },
        ico('spark', 'icon'),
        el('h2', null, t('الجديد والمحدّث')),
        el('a', { class: 'more', href: '/more?section=new&type=game', 'aria-label': t('عرض المزيد') },
          t('عرض المزيد'), ico('chevronStart', 'icon icon-sm')),
      );
      const list = el('div', { class: 'applist' });
      apps.forEach((a) => {
        const row = S.listRow(a);
        const updated = Number(a.updated_at || 0) > Number(a.created_at || 0) + 60;
        const info = row.querySelector('.info');
        if (info) info.append(el('span', { class: `gs-new-ribbon${updated ? ' is-updated' : ''}` },
          t(updated ? 'تم تحديثه' : 'وصل حديثاً')));
        list.append(row);
      });
      content.append(
        el('p', { class: 'gs-new-intro', 'data-noi18n': '' }, t('أحدث الألعاب والتحديثات')),
        el('div', { class: 'section' }, head, list),
      );
    }

    async function renderCategories() {
      const { categories } = await api('/api/categories?type=game');
      content.innerHTML = '';
      // Same labelled shelves as the apps page, but games-only groups.
      /* Same continuous grid as the apps page: all 100 game categories in one
       * unbroken 3-column sequence, no headings or separators. */
      /* Every shelf the owner listed is shown, always and in his order — an empty
       * one included (owner: «لماذا في فئات الألعاب يوجد 3 فقط؟ أصلح المشكلة»).
       * Hiding the shelves that hold nothing made his own list look wrong the
       * moment the shop was small. The row still states its real count. */
      const shown = categories;
      const row = (c) => el('a', { href: `/search?category=${c.slug}`, class: 'gs-cat-card' },
        el('div', { class: 'gs-cat-ico' }, ico(c.icon, 'icon')),
        el('div', { class: 'gs-cat-nm' }, S.categoryName(c.slug) || t(c.name)),
        el('div', { class: 'gs-cat-sub' }, `${c.count || 0} ${t('لعبة')}`),
      );
      const grid = el('div', { class: 'gs-cat-grid' });
      shown.forEach((c) => grid.append(row(c)));
      content.append(el('div', { class: 'section' }, grid));
    }
  });

  function pickCarousel(pool) {
    const seen = new Set();
    const withFeat = [];
    const without = [];
    pool.forEach((a) => {
      if (!a || seen.has(a.slug)) return;
      seen.add(a.slug);
      (a.feature_url ? withFeat : without).push(a);
    });
    return [...withFeat, ...without].slice(0, 8);
  }

  function posterSection(title, apps, moreHref) {
    if (!apps || !apps.length) return el('span');
    const row = el('div', { class: 'hrow' });
    apps.forEach((a) => row.append(S.posterCard(a)));
    return el('div', { class: 'section' },
      sectionHead(title, moreHref),
      row,
    );
  }

  // Section header. With `moreHref` the whole row is a "see all" link and the
  // chevron at its end (far left in Arabic) is the visible button that opens
  // the complete list of that section.
  function sectionHead(title, moreHref) {
    if (!moreHref) return el('div', { class: 'section-head' }, el('h2', null, title));
    return el('a', { class: 'section-head section-link', href: moreHref, 'aria-label': `${title} — ${t('عرض المزيد')}` },
      el('h2', null, title),
      el('span', { class: 'more', 'aria-hidden': 'true' }, ico('chevronStart', 'icon')),
    );
  }

  // Section with a vertical (list) / grid (2-col icons) view switch.
  const VIEW_KEY = 'gs_games_view';
  function toggleSection(title, apps) {
    if (!apps || !apps.length) return el('span');
    let mode = localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid';

    const body = el('div');
    const gridBtn = el('button', { type: 'button', 'aria-label': t('شبكة'), title: t('شبكة') }, ico('grid', 'icon'));
    const listBtn = el('button', { type: 'button', 'aria-label': t('قائمة'), title: t('قائمة') }, ico('list', 'icon'));

    function render() {
      body.innerHTML = '';
      gridBtn.classList.toggle('on', mode === 'grid');
      listBtn.classList.toggle('on', mode === 'list');
      if (mode === 'grid') {
        const grid = el('div', { class: 'grid-list' });
        apps.forEach((a) => grid.append(S.gridCard(a)));
        body.append(grid);
      } else {
        const list = el('div', { class: 'applist' });
        apps.forEach((a) => list.append(S.listRow(a)));
        body.append(list);
      }
    }
    function setMode(m) { if (m === mode) return; mode = m; try { localStorage.setItem(VIEW_KEY, m); } catch (e) {} render(); }
    gridBtn.onclick = () => setMode('grid');
    listBtn.onclick = () => setMode('list');

    render();
    const head = el('div', { class: 'section-head' });
    if (title) head.append(el('h2', null, title));
    else head.style.justifyContent = 'flex-start';
    head.append(el('div', { class: 'view-toggle' }, gridBtn, listBtn));
    return el('div', { class: 'section' }, head, body);
  }

  function rankedList(apps) {
    const list = el('div', { class: 'applist' });
    apps.forEach((a, i) => {
      const row = S.listRow(a);
      const rank = el('div', { style: { width: '24px', textAlign: 'center', fontWeight: '700', color: 'var(--text-2)', fontSize: '15px', flexShrink: '0' } }, String(i + 1));
      row.insertBefore(rank, row.firstChild);
      list.append(row);
    });
    return el('div', { class: 'section' }, list);
  }
})();
