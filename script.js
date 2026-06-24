/* ==================================================================
   味觉星球 — script.js
   作者：周光浩（学号 202509113016）
   模块：dataLoader / filter / searcher / renderer / visualizer / themeSwitcher / animations
   ================================================================== */

(() => {
  'use strict';

  /* ========== 0. 全局状态 ========== */
  const state = {
    raw: null,
    filtered: [],
    category: 'all',
    keyword: '',
    sortBy: 'default',
    theme: 'light',
    charts: { pie: null, radar: null, top5: null, scatter: null },
    resizeBound: false,    // 防止 resize 重复注册
    lastFocused: null,    // 弹窗打开前的焦点
    myRatings: {},        // {recipeId: 1-5}
    myStories: {},        // {recipeId: "故事文字"}
  };

  // localStorage 键名
  const LS_RATINGS = 'fp-myRatings-v1';
  const LS_STORIES = 'fp-myStories-v1';

  function loadMyData() {
    // 1) 读取用户已保存的数据
    let ratings = {};
    let stories = {};
    try { ratings = JSON.parse(localStorage.getItem(LS_RATINGS) || '{}'); } catch (e) {}
    try { stories = JSON.parse(localStorage.getItem(LS_STORIES) || '{}'); } catch (e) {}

    // 2) 用 data.json 的 defaults 补充缺失的 key（不覆盖已有数据）
    const defaults = (state.raw && state.raw.defaults) || {};
    let dirty = false;
    if (defaults.myRatings) {
      for (const [id, val] of Object.entries(defaults.myRatings)) {
        if (!(id in ratings)) { ratings[id] = val; dirty = true; }
      }
    }
    if (defaults.myStories) {
      for (const [id, val] of Object.entries(defaults.myStories)) {
        if (!(id in stories)) { stories[id] = val; dirty = true; }
      }
    }
    if (dirty) {
      localStorage.setItem(LS_RATINGS, JSON.stringify(ratings));
      localStorage.setItem(LS_STORIES, JSON.stringify(stories));
    }

    state.myRatings = ratings;
    state.myStories = stories;
  }

  function saveMyRating(id, v) {
    if (v <= 0) delete state.myRatings[id];
    else state.myRatings[id] = v;
    localStorage.setItem(LS_RATINGS, JSON.stringify(state.myRatings));
  }

  function saveMyStory(id, text) {
    text = (text || '').trim();
    if (!text) delete state.myStories[id];
    else state.myStories[id] = text;
    localStorage.setItem(LS_STORIES, JSON.stringify(state.myStories));
  }

  /* ========== 1. 工具函数 ========== */
  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));

  const debounce = (fn, delay = 300) => {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), delay);
    };
  };

  function prefersReducedMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  const categoryName = (id) => {
    const m = state.raw?.meta?.categories?.find(c => c.id === id);
    return m ? m.name : id;
  };

  const categoryColor = (id) => {
    const m = state.raw?.meta?.categories?.find(c => c.id === id);
    return m ? m.color : '#888';
  };

  const escapeHtml = (str) => {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  };

  const parseDuration = (s) => {
    const m = String(s).match(/(\d+)/);
    return m ? parseInt(m[1], 10) : 999;
  };

  // 注入卡片入场动画 keyframes（提到 IIFE 顶部，确保 DOMContentLoaded 前就绪）
  (() => {
    const styleEl = document.createElement('style');
    styleEl.textContent = `
      @keyframes cardIn {
        from { opacity: 0; transform: translateY(12px); }
        to   { opacity: 1; transform: translateY(0); }
      }
    `;
    document.head.appendChild(styleEl);
  })();

  // SVG 评分星星（更精致，跨平台一致）
  let _starId = 0;
  const renderStars = (rating) => {
    const full = Math.floor(rating);
    const half = rating - full >= 0.5 ? 1 : 0;
    const empty = 5 - full - half;
    const star = (fillPct) => {
      const id = `star-${++_starId}`;
      return `
        <svg viewBox="0 0 24 24" class="star" aria-hidden="true">
          <defs>
            <linearGradient id="${id}">
              <stop offset="${fillPct}%" stop-color="#F5B731"/>
              <stop offset="${fillPct}%" stop-color="rgba(255,255,255,.35)"/>
            </linearGradient>
          </defs>
          <path d="M12 2l3.09 6.26L22 9.27l-5 4.87L18.18 22 12 18.56 5.82 22 7 14.14 2 9.27l6.91-1.01L12 2z"
                fill="url(#${id})" stroke="#F5B731" stroke-width="1"/>
        </svg>`;
    };
    return Array(full).fill(0).map(() => star(100)).join('')
      + (half ? star(50) : '')
      + Array(empty).fill(0).map(() => star(0)).join('');
  };

  /* ========== 2. 数据加载 ========== */
  async function loadData() {
    try {
      const res = await fetch('./data.json');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      state.raw = await res.json();
      state.filtered = [...state.raw.recipes];
      initApp();
    } catch (err) {
      console.error('[loadData] 失败：', err);
      $('#recipeGrid').innerHTML = `
        <div class="empty" style="grid-column:1/-1">
          <div class="empty__icon">⚠️</div>
          <p class="empty__title">数据加载失败</p>
          <p class="empty__desc">请通过 http server 访问页面（不能直接 file:// 打开）<br/>本地启动：<code>python -m http.server 8000</code></p>
        </div>`;
    }
  }

  /* ========== 3. 应用初始化 ========== */
  function initApp() {
    loadMyData();
    bindEvents();
    setupAnimations();
    setupReadingProgress();
    setupHeroParallax();
    initTheme();
    applyFilter();
    renderDashboard();
    renderTimeline();
    updateRecipeCount();
  }

  /* ========== 4. (已删除标签云模块) ========== */

  /* ========== 5. 事件绑定 ========== */
  function bindEvents() {
    // 分类 Tab
    $$('#categoryTabs .tab').forEach(tab => {
      tab.addEventListener('click', () => {
        $$('#categoryTabs .tab').forEach(t => {
          t.classList.remove('is-active');
          t.setAttribute('aria-selected', 'false');
        });
        tab.classList.add('is-active');
        tab.setAttribute('aria-selected', 'true');
        state.category = tab.dataset.cat;
        applyFilter();
      });
    });

    // 搜索（防抖 300ms）
    const searchInput = $('#searchInput');
    const onSearch = debounce((e) => {
      state.keyword = e.target.value.trim().toLowerCase();
      $('#searchClear').classList.toggle('is-visible', !!state.keyword);
      applyFilter();
    }, 300);
    searchInput.addEventListener('input', onSearch);

    // 清空搜索
    $('#searchClear').addEventListener('click', () => {
      searchInput.value = '';
      state.keyword = '';
      $('#searchClear').classList.remove('is-visible');
      applyFilter();
      searchInput.focus();
    });

    // 排序
    $('#sortSelect').addEventListener('change', (e) => {
      state.sortBy = e.target.value;
      applyFilter();
    });

    // 主题切换
    $('#themeToggle').addEventListener('click', toggleTheme);

    // 模态框关闭
    $$('[data-modal-close]').forEach(el => el.addEventListener('click', closeModal));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !$('#modal').hidden) closeModal();
    });

    // 移动端导航
    const burger = $('#navBurger');
    const menu = $('.nav__menu');
    burger.addEventListener('click', () => {
      const open = menu.classList.toggle('is-open');
      burger.classList.toggle('is-open');
      burger.setAttribute('aria-expanded', String(open));
      // 锁定 / 解锁背景滚动
      document.body.style.overflow = open ? 'hidden' : '';
    });

    // 点击导航后关闭汉堡菜单
    $$('.nav__link').forEach(link => {
      link.addEventListener('click', () => {
        menu.classList.remove('is-open');
        burger.classList.remove('is-open');
        burger.setAttribute('aria-expanded', 'false');
        document.body.style.overflow = '';
      });
    });

    // 返回顶部
    const toTop = $('#toTop');
    window.addEventListener('scroll', () => {
      toTop.hidden = window.scrollY < 600;
    }, { passive: true });
    toTop.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    // 卡片上 5 星评分（事件委托，阻止冒泡不打开弹窗）
    const grid = $('#recipeGrid');
    grid.addEventListener('click', (e) => {
      const star = e.target.closest('.my-star');
      if (!star) return;
      e.stopPropagation();
      e.preventDefault();
      const card = star.closest('.card');
      if (!card) return;
      const id = parseInt(card.dataset.id, 10);
      const v = parseInt(star.dataset.v, 10);
      const cur = state.myRatings[id] || 0;
      saveMyRating(id, cur === v ? 0 : v);  // 再点同一颗=取消
      renderGrid();
      renderDashboard();
    });
  }

  /* ========== 6. 过滤 / 排序 ========== */
  function applyFilter() {
    const { recipes } = state.raw;
    const kw = state.keyword;
    const cat = state.category;

    let list = recipes.filter(r => {
      if (cat !== 'all' && r.category !== cat) return false;
      if (kw) {
        const hay = (r.title + ' ' + r.description + ' ' + r.tags.join(' ')).toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

    // 排序
    switch (state.sortBy) {
      case 'rating':
        list.sort((a, b) => b.rating - a.rating);
        break;
      case 'mine':
        list.sort((a, b) => (state.myRatings[b.id] || 0) - (state.myRatings[a.id] || 0));
        break;
      case 'duration':
        list.sort((a, b) => parseDuration(a.duration) - parseDuration(b.duration));
        break;
      default:
        // 保持原顺序
        break;
    }

    state.filtered = list;
    renderGrid();
  }

  /* ========== 7. 卡片渲染 ========== */
  function renderGrid() {
    const grid = $('#recipeGrid');
    const empty = $('#emptyState');

    if (state.filtered.length === 0) {
      grid.innerHTML = '';
      empty.hidden = false;
      return;
    }
    empty.hidden = true;

    grid.innerHTML = state.filtered.map((r, i) => {
      const catColor = categoryColor(r.category);
      const safeTitle = escapeHtml(r.title);
      const myR = state.myRatings[r.id] || 0;
      const story = state.myStories[r.id] || '';
      const stars = [1, 2, 3, 4, 5].map(n =>
        `<span class="my-star ${n <= myR ? 'is-on' : ''}" data-v="${n}" role="button" aria-label="评 ${n} 星">★</span>`
      ).join('');
      const storyHtml = story
        ? `<p class="card__story">“${escapeHtml(story.length > 30 ? story.slice(0, 30) + '…' : story)}”</p>`
        : '';
      return `
        <article class="card" data-id="${r.id}" tabindex="0"
                 style="animation: cardIn .4s ${i * 0.04}s both"
                 aria-label="查看 ${safeTitle} 详情">
          <div class="card__cover">
            <img src="${escapeHtml(r.cover)}" alt="${safeTitle}" loading="lazy"
                 onerror="this.classList.add('is-broken');this.closest('.card__cover').classList.add('is-broken');" />
            <span class="card__cat" style="background:${catColor}">${escapeHtml(categoryName(r.category))}</span>
            <span class="card__rating">${r.rating.toFixed(1)}</span>
            <span class="card__title-overlay" aria-hidden="true">${safeTitle}</span>
          </div>
          <div class="card__body">
            <h3 class="card__title">${safeTitle}</h3>
            <div class="card__meta">
              <span>🔥 难度 ${r.difficulty}</span>
              <span>⏱ ${escapeHtml(r.duration)}</span>
            </div>
            <div class="card__tags">
              ${r.tags.map(t => `<span class="card__tag">#${escapeHtml(t)}</span>`).join('')}
            </div>
            <div class="card__my" data-stop>
              <span class="card__my-label">我的评分</span>
              <span class="card__my-stars" data-stars>${stars}</span>
            </div>
            ${storyHtml}
          </div>
        </article>`;
    }).join('');

    // 绑定卡片点击 / 键盘 Enter
    $$('.card', grid).forEach(card => {
      const open = () => {
        const id = parseInt(card.dataset.id, 10);
        openModal(id);
      };
      card.addEventListener('click', open);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          open();
        }
      });
    });
  }

  /* ========== 8. 详情弹窗（含焦点管理） ========== */
  function openModal(id) {
    const r = state.raw.recipes.find(x => x.id === id);
    if (!r) return;
    const catColor = categoryColor(r.category);

    // 记录打开前的焦点，用于关闭后回退
    state.lastFocused = document.activeElement;

    const myR = state.myRatings[r.id] || 0;
    const myS = state.myStories[r.id] || '';
    const myStars = [1, 2, 3, 4, 5].map(n =>
      `<button type="button" class="modal-star ${n <= myR ? 'is-on' : ''}" data-v="${n}" aria-label="评 ${n} 星">★</button>`
    ).join('');

    $('#modalContent').innerHTML = `
      <div class="modal__cover">
        <img src="${escapeHtml(r.cover)}" alt="${escapeHtml(r.title)}" />
      </div>
      <div class="modal__body">
        <span class="modal__cat" style="background:${catColor}">${escapeHtml(categoryName(r.category))}</span>
        <h2 class="modal__title">${escapeHtml(r.title)}</h2>
        <div class="modal__meta">
          <span>🔥 难度 <strong>${r.difficulty}/5</strong></span>
          <span>⏱ 耗时 <strong>${escapeHtml(r.duration)}</strong></span>
          <span class="modal__stars">${renderStars(r.rating)} <strong>${r.rating.toFixed(1)}</strong></span>
          <span>👁 <strong>${r.views}</strong></span>
          <span>💖 我的 <strong>${myR || '—'}</strong></span>
        </div>
        <div class="modal__tags">
          ${r.tags.map(t => `<span class="card__tag">#${escapeHtml(t)}</span>`).join('')}
        </div>
        <div class="modal__section">
          <h4>菜品介绍</h4>
          <p class="modal__desc">${escapeHtml(r.description)}</p>
        </div>
        <div class="modal__section">
          <h4>食材清单</h4>
          <ul class="modal__list">
            ${r.ingredients.map(i => `<li>${escapeHtml(i)}</li>`).join('')}
          </ul>
        </div>
        <div class="modal__section">
          <h4>制作步骤</h4>
          <ol class="modal__steps">
            ${r.steps.map(s => `<li>${escapeHtml(s)}</li>`).join('')}
          </ol>
        </div>

        <!-- 我的美食记忆 -->
        <div class="modal__section modal__my-section">
          <h4>🌟 我的美食记忆</h4>
          <div class="modal__my">
            <div class="modal__my-row">
              <span class="modal__my-label">喜爱程度</span>
              <span class="modal__my-stars" data-modal-stars>${myStars}</span>
              ${myR > 0 ? '<button type="button" class="modal__my-clear" data-modal-clear>清除评分</button>' : ''}
            </div>
            <div class="modal__my-row">
              <label class="modal__my-label" for="myStoryInput">关于这道菜的小故事</label>
              <textarea id="myStoryInput" class="modal__my-story" rows="3"
                placeholder="比如：曾经一口气吃了三串冰糖葫芦，糖衣在嘴里炸开的感觉，到现在还记得。">${escapeHtml(myS)}</textarea>
              <div class="modal__my-actions">
                <button type="button" class="modal__my-save" data-modal-save>保存故事</button>
                <span class="modal__my-tip" id="myStoryTip">故事会自动保存到本地浏览器</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    const modal = $('#modal');
    modal.hidden = false;
    modal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';

    // 绑定弹窗内 5 星 + 故事保存
    const starsBox = $('[data-modal-stars]', modal);
    if (starsBox) {
      starsBox.addEventListener('click', (e) => {
        const btn = e.target.closest('.modal-star');
        if (!btn) return;
        const v = parseInt(btn.dataset.v, 10);
        const cur = state.myRatings[r.id] || 0;
        saveMyRating(r.id, cur === v ? 0 : v);
        openModal(r.id);  // 重新渲染
        renderDashboard();
      });
    }
    const clearBtn = $('[data-modal-clear]', modal);
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        saveMyRating(r.id, 0);
        openModal(r.id);
        renderDashboard();
      });
    }
    const saveBtn = $('[data-modal-save]', modal);
    if (saveBtn) {
      saveBtn.addEventListener('click', () => {
        const text = $('#myStoryInput', modal).value;
        saveMyStory(r.id, text);
        const tip = $('#myStoryTip', modal);
        if (tip) {
          tip.textContent = '✓ 已保存到本地';
          setTimeout(() => { tip.textContent = '故事会自动保存到本地浏览器'; }, 1800);
        }
        renderGrid();
        renderDashboard();
      });
    }

    // 焦点移到关闭按钮
    setTimeout(() => $('.modal__close', modal)?.focus(), 0);
  }

  function closeModal() {
    const modal = $('#modal');
    if (modal.hidden) return;
    modal.hidden = true;
    modal.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    // 焦点回退到原触发元素
    if (state.lastFocused && typeof state.lastFocused.focus === 'function') {
      state.lastFocused.focus();
    }
  }

  /* ========== 9. 数据看板 ========== */
  function renderDashboard() {
    renderStatCounters();
    renderCharts();
  }

  function renderStatCounters() {
    // 1) data-counter 元素：动画计数
    $$('.stat-card__value[data-counter]').forEach(el => {
      const target = parseFloat(el.dataset.counter);
      const decimals = parseInt(el.dataset.decimals || '0', 10);
      animateNumber(el, target, decimals, 1400);
    });
    // 2) 我的真实数据（localStorage）
    const ratings = Object.keys(state.myRatings).length;
    const stories = Object.keys(state.myStories).length;
    const rEl = $('#statMyRatings');
    const sEl = $('#statMyStories');
    if (rEl) animateNumber(rEl, ratings, 0, 800);
    if (sEl) animateNumber(sEl, stories, 0, 800);
  }

  function animateNumber(el, target, decimals, duration) {
    const start = performance.now();
    const step = (now) => {
      const t = Math.min((now - start) / duration, 1);
      // easeOutCubic
      const eased = 1 - Math.pow(1 - t, 3);
      const cur = target * eased;
      el.textContent = decimals > 0 ? cur.toFixed(decimals) : Math.floor(cur).toLocaleString();
      if (t < 1) requestAnimationFrame(step);
      else el.textContent = decimals > 0 ? target.toFixed(decimals) : target.toLocaleString();
    };
    requestAnimationFrame(step);
  }

  // 主题色配置（避免重复 setOption 时字符串不一致）
  function chartTheme() {
    const isDark = state.theme === 'dark';
    return {
      isDark,
      textColor: isDark ? '#c8b9aa' : '#6b5d52',
      axisColor: isDark ? '#3a302a' : '#e6d5c2',
      tooltipBg: isDark ? '#251c17' : '#fff',
      barColor: isDark ? '#f0a868' : '#e76f51',
      barColorAlt: isDark ? '#f4a261' : '#f4a261',
    };
  }

  // TOP5 横向柱状图：基于真实评分 (state.myRatings)
  function top5Option() {
    const t = chartTheme();

    // 收集评分：[{id, title, myRating, story}, ...]，按 myRating 倒序取前 5
    const list = state.raw.recipes
      .map(r => ({
        id: r.id,
        title: r.title,
        rating: state.myRatings[r.id] || 0,
        story: state.myStories[r.id] || '',
      }))
      .filter(x => x.rating > 0)
      .sort((a, b) => b.rating - a.rating)
      .slice(0, 5);

    if (list.length === 0) {
      return {
        title: { text: '（暂未评分）', left: 'center', top: 'middle', textStyle: { color: t.textColor, fontSize: 16, fontWeight: 'normal' } },
      };
    }

    // 反转顺序，让最高的在最上面
    const data = list.slice().reverse();

    return {
      grid: { left: 90, right: 50, top: 20, bottom: 30, containLabel: false },
      tooltip: {
        trigger: 'item',
        backgroundColor: t.tooltipBg,
        textStyle: { color: t.textColor, fontSize: 13 },
        borderColor: t.axisColor,
        borderWidth: 1,
        formatter: (p) => {
          const item = data[p.dataIndex];
          const story = item.story ? `<br/><span style="color:#999">${item.story.slice(0, 60)}${item.story.length > 60 ? '…' : ''}</span>` : '';
          return `<b>${item.title}</b><br/>喜爱：${item.rating} ★${story}`;
        },
      },
      xAxis: {
        type: 'value',
        max: 5,
        min: 0,
        axisLabel: { color: t.textColor, formatter: '{value} ★' },
        splitLine: { lineStyle: { color: t.axisColor, type: 'dashed' } },
        axisLine: { show: false },
        axisTick: { show: false },
      },
      yAxis: {
        type: 'category',
        data: data.map(d => d.title),
        axisLabel: { color: t.textColor, fontSize: 13, fontWeight: 600 },
        axisLine: { show: false },
        axisTick: { show: false },
      },
      series: [{
        type: 'bar',
        data: data.map(d => d.rating),
        barWidth: 18,
        itemStyle: {
          color: {
            type: 'linear', x: 0, y: 0, x2: 1, y2: 0,
            colorStops: [
              { offset: 0, color: t.barColorAlt },
              { offset: 1, color: t.barColor },
            ],
          },
          borderRadius: [0, 9, 9, 0],
        },
        label: {
          show: true,
          position: 'right',
          formatter: '{c} ★',
          color: t.textColor,
          fontWeight: 600,
        },
      }],
    };
  }

  function renderCharts() {
    if (typeof echarts === 'undefined') return;

    if (!state.charts.top5) {
      state.charts.top5 = echarts.init($('#chartTop5'), null, { renderer: 'canvas' });
    }
    state.charts.top5.setOption(top5Option(), true);

    if (!state.charts.scatter) {
      state.charts.scatter = echarts.init($('#chartScatter'), null, { renderer: 'canvas' });
    }
    state.charts.scatter.setOption(scatterOption(), true);

    // 关键修复：resize 监听器只注册一次
    if (!state.resizeBound) {
      window.addEventListener('resize', () => {
        state.charts.top5?.resize();
        state.charts.scatter?.resize();
      });
      state.resizeBound = true;
    }
  }

  function refreshChartTheme() {
    // 不再 dispose + 重建，直接 setOption 平滑更新
    if (state.charts.top5) state.charts.top5.setOption(top5Option(), true);
    if (state.charts.scatter) state.charts.scatter.setOption(scatterOption(), true);
  }

  // 散点图：X=综合评分(1-5★)、Y=耗时(min)，按菜系着色，半径映射难度
  function scatterOption() {
    const t = chartTheme();
    const cats = state.raw?.meta?.categories || [];

    // 按菜系分组，每个菜系一条 series（这样图例能按菜系展示）
    const grouped = cats.map(c => {
      const items = state.raw.recipes
        .filter(r => r.category === c.id)
        .map(r => {
          const minutes = parseDuration(r.duration);
          return {
            name: r.title,
            value: [r.rating, minutes, r.difficulty, state.myRatings[r.id] || 0, r.category],
            symbolSize: 10 + r.difficulty * 3,
          };
        });
      return { name: c.name, items, color: c.color };
    }).filter(g => g.items.length > 0);

    return {
      tooltip: {
        trigger: 'item',
        backgroundColor: t.tooltipBg,
        textStyle: { color: t.textColor, fontSize: 13 },
        borderColor: t.axisColor,
        borderWidth: 1,
        formatter: (p) => {
          const d = p.data.value;
          const cat = cats.find(c => c.id === d[4])?.name || d[4];
          return `<b>${p.data.name}</b><br/>` +
                 `菜系：${cat}<br/>` +
                 `综合评分：${d[0].toFixed(1)} ★<br/>` +
                 `耗时：${d[1]} 分钟<br/>` +
                 `难度：${d[2]} / 5<br/>` +
                 `我的评分：${d[3] || '—'} ★`;
        },
      },
      legend: {
        bottom: 0,
        textStyle: { color: t.textColor, fontSize: 12 },
        itemWidth: 12,
        itemHeight: 12,
        icon: 'roundRect',
      },
      grid: { left: 50, right: 20, top: 20, bottom: 50 },
      xAxis: {
        type: 'value',
        name: '综合评分',
        nameLocation: 'middle',
        nameGap: 26,
        nameTextStyle: { color: t.textColor, fontSize: 12 },
        min: 3.5,
        max: 5,
        interval: 0.25,
        axisLabel: { color: t.textColor, formatter: (v) => v.toFixed(2).replace(/\.00$/, '') + '★' },
        splitLine: { lineStyle: { color: t.axisColor, type: 'dashed' } },
        axisLine: { lineStyle: { color: t.axisColor } },
        axisTick: { lineStyle: { color: t.axisColor } },
      },
      yAxis: {
        type: 'value',
        name: '耗时(分钟)',
        nameLocation: 'middle',
        nameGap: 38,
        nameTextStyle: { color: t.textColor, fontSize: 12 },
        axisLabel: { color: t.textColor },
        splitLine: { lineStyle: { color: t.axisColor, type: 'dashed' } },
        axisLine: { lineStyle: { color: t.axisColor } },
        axisTick: { lineStyle: { color: t.axisColor } },
      },
      series: grouped.map(g => ({
        name: g.name,
        type: 'scatter',
        data: g.items,
        itemStyle: {
          color: g.color,
          opacity: 0.85,
          shadowBlur: 8,
          shadowColor: g.color,
        },
        emphasis: {
          itemStyle: { borderColor: '#fff', borderWidth: 2 },
        },
      })),
    };
  }

  /* ========== 10. 时间线 ========== */
  function renderTimeline() {
    const groups = {};
    state.raw.recipes.forEach(r => {
      const ym = r.date.slice(0, 7); // YYYY-MM
      if (!groups[ym]) groups[ym] = [];
      groups[ym].push(r);
    });
    const sortedKeys = Object.keys(groups).sort().reverse();
    const html = sortedKeys.map(ym => {
      const [y, m] = ym.split('-');
      return `
        <div class="tl-item">
          <div class="tl-item__date">${y} 年 ${parseInt(m, 10)} 月</div>
          ${groups[ym].map(r => `
            <div class="tl-item__title">${escapeHtml(r.title)}</div>
            <div class="tl-item__meta">${escapeHtml(categoryName(r.category))} · 评分 ${r.rating.toFixed(1)} · 我的 ${state.myRatings[r.id] || 0} ★</div>
          `).join('')}
        </div>`;
    }).join('');
    $('#timeline').innerHTML = html;
  }

  /* ========== 11. 主题切换 ========== */
  function initTheme() {
    const saved = localStorage.getItem('theme');
    if (saved === 'dark' || saved === 'light') {
      state.theme = saved;
    } else {
      // 默认浅色；可扩展为跟随系统
      state.theme = 'light';
    }
    applyTheme();
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    $('#themeIcon').textContent = state.theme === 'dark' ? '🌙' : '☀️';
    localStorage.setItem('theme', state.theme);
    // 同步更新 theme-color meta
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', state.theme === 'dark' ? '#1a1410' : '#fff6ec');
  }

  function toggleTheme() {
    state.theme = state.theme === 'light' ? 'dark' : 'light';
    applyTheme();
    refreshChartTheme();
  }

  /* ========== 12. 入场动画 ========== */
  function setupAnimations() {
    const obs = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          const delay = parseInt(entry.target.dataset.delay || '0', 10);
          setTimeout(() => entry.target.classList.add('is-visible'), delay);
          obs.unobserve(entry.target);
        }
      });
    }, { threshold: 0.1, rootMargin: '0px 0px -60px 0px' });

    $$('[data-anim]').forEach(el => obs.observe(el));
  }

  function setupReadingProgress() {
    const bar = document.getElementById('readingProgressBar');
    if (!bar) return;

    const onScroll = () => {
      const doc = document.documentElement;
      const scrollTop = doc.scrollTop || document.body.scrollTop;
      const scrollHeight = doc.scrollHeight - doc.clientHeight;
      const pct = scrollHeight > 0 ? (scrollTop / scrollHeight) * 100 : 0;
      bar.style.width = Math.max(0, Math.min(100, pct)) + '%';
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  function setupHeroParallax() {
    if (prefersReducedMotion()) return;

    const hero = document.getElementById('hero');
    if (!hero) return;

    const orbs = hero.querySelectorAll('.hero__orb');
    if (!orbs.length) return;

    let raf = 0;
    const onMove = (clientX, clientY) => {
      const rect = hero.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const x = (clientX - rect.left) / rect.width - 0.5;
      const y = (clientY - rect.top) / rect.height - 0.5;
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        orbs.forEach((orb, i) => {
          const k = (i + 1) * 14;
          orb.style.setProperty('--px', `${x * k}px`);
          orb.style.setProperty('--py', `${y * k}px`);
        });
      });
    };

    hero.addEventListener('mousemove', (e) => onMove(e.clientX, e.clientY));
  }

  /* ========== 13. 数字更新 ========== */
  function updateRecipeCount() {
    const el = $('#heroRecipeCount');
    if (el) el.textContent = state.raw.recipes.length;
  }

  /* ========== 启动 ========== */
  document.addEventListener('DOMContentLoaded', loadData);
})();
