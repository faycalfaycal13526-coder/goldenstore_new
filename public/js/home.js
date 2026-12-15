// Home page — single "All apps" feed with Play-style top tabs (For you / Top charts / Categories).
(function () {
  const S = window.Store;
  const { el, ico, api, getQuery, t } = S;
  /* The cached-list wrapper, when this build has it. The installed APK ships its
     own copies of these files, so a bundle where home.js is newer than store.js
     must not die on a missing helper — it simply fetches directly. */
  const apiList = typeof S.apiList === 'function' ? S.apiList : S.api;
  const root = document.getElementById('root');

  S.bottomNav('apps');

  const PAGE_URL = '/apps';
  const TOP_TABS = [
    { key: 'foryou', label: 'محتوى يهمّك' },
    { key: 'top', label: 'الأكثر رواجًا' },
    { key: 'rated', label: 'الأعلى تقييماً' },
    { key: 'new', label: 'الجديد والمحدّث' },
    { key: 'categories', label: 'الفئات' },
  ];
  // Translate tab labels at render time so they're instant

  S.ready((user) => {
    root.innerHTML = '';
    root.append(S.topbarSearch(user));

    // Round 41: a shared link such as /apps#top opens on that very tab.
    /* Round 42 (owner again: «في صفحة التطبيقات والألعاب عدل الرابط الذي في
       الفوق»): every top tab now has ONE real, shareable URL — /apps?tab=top —
       and the legacy #top form still works, so an old shared link keeps opening
       the right tab after a reload. */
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
        /* Round 41 (owner: «في صفحة التطبيقات والألعاب عدل الرابط الذي في الفوق»):
           the top tab is a real <a> to its own page (/apps or /games) instead of
           a dead <button>, so it can be opened, long-pressed, copied and shared.
           A plain tap still switches the tab in place (no reload). */
        const isCurrent = t_item.key === topTab;
        const tabNode = el('a', {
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
        }, t(t_item.label));
        tabsBar.append(tabNode);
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

    function baseQuery() { return 'type=app'; }
    function filt(apps) { return apps || []; }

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

    function q(params) {
      const base = baseQuery();
      return `/api/apps?${base ? base + '&' : ''}${params}`;
    }

    /* One draw routine, so the cached copy and the fresh copy look identical. */
    function paintForYou(list) {
      const recentApps = filt(list.recent && list.recent.apps);
      const popularApps = filt(list.popular && list.popular.apps);
      const topApps = filt(list.top && list.top.apps);

      // Build a single deduplicated pool of ALL apps
      const seenAll = new Set();
      const allApps = [];
      [...recentApps, ...popularApps, ...topApps].forEach((a) => {
        if (!a || seenAll.has(a.slug)) return;
        seenAll.add(a.slug);
        allApps.push(a);
      });

      if (!allApps.length) {
        content.append(S.emptyState(t('لا توجد تطبيقات بعد'), t('ستظهر هنا تطبيقات المتجر فور إضافتها من لوحة الإدارة.')));
        return;
      }

      // Editors' choice carousel — visual hero only, does NOT consume apps
      const carouselApps = pickCarousel(allApps).slice(0, 6);
      if (carouselApps.length) content.append(S.featureCarousel(carouselApps));

      // Track which slugs are shown in browsable sections to avoid duplication
      const usedSlugs = new Set();

      // "موصى به لك" — horizontal poster row. The chevron at the end of its
      // header opens the full, endlessly scrolling list (/more).
      const recommended = (popularApps.length ? popularApps : recentApps).slice(0, 8);
      if (recommended.length) {
        content.append(posterSection(t('موصى به لك'), recommended, '/more?section=recommended&type=app'));
        recommended.forEach((a) => usedSlugs.add(a.slug));
      }

      // Directly under "موصى به لك": grid/list toggle showing the FULL catalog.
      // Show every app here (recommended ones first) so nothing is ever hidden
      // from the grid/list view — apps highlighted in the row above still appear
      // in the browsable grid below.
      const leftover = allApps.filter((a) => !usedSlugs.has(a.slug));
      const inRecommended = allApps.filter((a) => usedSlugs.has(a.slug));
      const others = [...inRecommended, ...leftover];
      if (others.length) content.append(toggleSection('', others));
    }

    /* «التطبيقات» never showed a picture of the store until the network answered.
       The list this phone already has is now drawn in the same frame as the tap
       (owner's screenshots: a long grey skeleton, no header, for seconds), and
       the fresh copy replaces it underneath when it lands. */
    async function renderForYou() {
      const KEYS = [q('sort=recent&limit=60'), q('sort=popular&limit=30'), q('sort=rating&limit=30')];
      /* This page is the store's front door: if it cannot show a real list, it must
         still show the store's own layout instead of a bare grid of names. The
         «no apps» state is the honest answer when the catalogue is empty. */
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
        } catch (e) { /* nothing stored yet */ }
      }
      const [recent, popular, top] = await Promise.all([
        apiList(KEYS[0]).catch(() => ({ apps: [] })),
        apiList(KEYS[1]).catch(() => ({ apps: [] })),
        apiList(KEYS[2]).catch(() => ({ apps: [] })),
      ]);
      if (topTab !== 'foryou') return;                       // the user switched tab meanwhile
      if (painted && !(recent.apps || []).length) return;    // network failed: keep the cached page
      content.innerHTML = '';
      if (!(recent.apps || []).length && !(popular.apps || []).length) {
        /* Nothing came back: an honest, translated empty state inside the normal
           page frame (tabs + toggle), never a nameless list. */
        content.append(S.emptyState(t('لا توجد تطبيقات بعد'), t('ستظهر هنا تطبيقات المتجر فور إضافتها من لوحة الإدارة.')));
        return;
      }
      paintForYou({ recent, popular, top });
    }

    async function renderTop() {
      const res = await apiList(q('sort=popular&limit=60'));
      const apps = filt(res.apps).slice(0, 50);
      content.innerHTML = '';
      if (!apps.length) { content.append(S.emptyState(t('لا توجد تطبيقات بعد'))); return; }
      const list = el('div', { class: 'applist' });
      apps.forEach((a, i) => {
        const row = S.listRow(a);
        const rank = el('div', { style: { width: '24px', textAlign: 'center', fontWeight: '700', color: 'var(--text-2)', fontSize: '15px', flexShrink: '0' } }, String(i + 1));
        row.insertBefore(rank, row.firstChild);
        list.append(row);
      });
      content.append(el('div', { class: 'section' }, list));
    }

    async function renderTopRated() {
      const res = await apiList(q('sort=rating&limit=60'));
      const apps = filt(res.apps).filter((a) => S.ratingCountOf(a) > 0).slice(0, 50);
      content.innerHTML = '';
      if (!apps.length) { content.append(S.emptyState(t('لا توجد تطبيقات مقيّمة بعد'), t('قيّم التطبيقات لتظهر هنا الأعلى تقييماً.'))); return; }
      const list = el('div', { class: 'applist' });
      apps.forEach((a, i) => {
        const row = S.listRow(a);
        const rank = el('div', { style: { width: '24px', textAlign: 'center', fontWeight: '700', color: 'var(--text-2)', fontSize: '15px', flexShrink: '0' } }, String(i + 1));
        row.insertBefore(rank, row.firstChild);
        list.append(row);
      });
      content.append(el('div', { class: 'section' }, list));
    }

    // "الجديد والمحدّث" — placed right before the Categories tab. Shows the
    // newest arrivals plus apps whose updated_at is newer than created_at.
    async function renderNewUpdated() {
      const res = await apiList(q('sort=recent&limit=60'));
      const apps = filt(res.apps).slice(0, 24);
      content.innerHTML = '';
      if (!apps.length) {
        content.append(S.emptyState(t('لا توجد تطبيقات جديدة بعد'), t('اكتشف ما وصل حديثاً إلى المتجر')));
        return;
      }
      const head = el('div', { class: 'section-head gs-new-section-head' },
        ico('spark', 'icon'),
        el('h2', null, t('الجديد والمحدّث')),
        el('a', { class: 'more', href: '/more?section=new&type=app', 'aria-label': t('عرض المزيد') },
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
        el('p', { class: 'gs-new-intro', 'data-noi18n': '' }, t('أحدث التطبيقات والتحديثات')),
        el('div', { class: 'section' }, head, list),
      );
    }

    async function renderCategories() {
      const { categories } = await api('/api/categories?type=app');
      content.innerHTML = '';
      /* Owner: «متتالية وبدون فواصل» — ONE continuous 3-column grid holding all
       * 100 app categories. No group headings or dividers break the flow; the
       * server's order is kept so the sequence stays stable. */
      /* Every shelf the owner listed is shown, always and in his order — an empty
       * one included (owner: «لماذا في فئات الألعاب يوجد 3 فقط؟ أصلح المشكلة»).
       * Hiding the shelves that hold nothing made his own list look wrong the
       * moment the shop was small. The row still states its real count. */
      const shown = categories;
      const row = (c) => el('a', { href: `/search?category=${c.slug}`, class: 'gs-cat-card' },
        el('div', { class: 'gs-cat-ico' }, ico(c.icon, 'icon')),
        el('div', { class: 'gs-cat-nm' }, S.categoryName(c.slug) || t(c.name)),
        el('div', { class: 'gs-cat-sub' }, `${c.count || 0} ${t('تطبيق')}`),
      );
      const grid = el('div', { class: 'gs-cat-grid' });
      shown.forEach((c) => grid.append(row(c)));
      content.append(el('div', { class: 'section' }, grid));
    }
  });

  // Choose carousel apps: prefer those with a feature graphic, de-duplicated,
  // then top up with the best remaining apps so the carousel is never empty.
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
    apps.forEach((a) => row.append(window.Store.posterCard(a)));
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
  const VIEW_KEY = 'gs_home_view';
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
        // Square grid cards
        const grid = el('div', { class: 'grid-list' });
        apps.forEach((a) => grid.append(window.Store.gridCard(a)));
        body.append(grid);
      } else {
        // Single column list
        const list = el('div', { class: 'applist' });
        apps.forEach((a) => list.append(window.Store.listRow(a)));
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
})();
