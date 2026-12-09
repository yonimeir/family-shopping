/* ==========================================================================
   איך אפליקציה חושבת — מנוע הלמידה ו-8 המעבדות האינטראקטיביות
   ========================================================================== */

(function () {
  'use strict';

  var STORAGE_KEY = 'ek_course_progress_v1';
  var MODULES = [].concat(window.EK_COURSE_PART1 || [], window.EK_COURSE_PART2 || []);
  var GLOSSARY = window.EK_COURSE_GLOSSARY || [];

  var defaultProgress = {
    completed: {},
    quizAnswers: {},
    lastRoute: 'overview',
    theme: 'light'
  };

  function loadProgress() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return Object.assign({}, defaultProgress);
      var parsed = JSON.parse(raw);
      return {
        completed: parsed.completed || {},
        quizAnswers: parsed.quizAnswers || {},
        lastRoute: parsed.lastRoute || 'overview',
        theme: parsed.theme === 'dark' ? 'dark' : 'light'
      };
    } catch (_e) {
      return Object.assign({}, defaultProgress);
    }
  }

  var state = loadProgress();
  var currentRoute = 'overview';
  var searchQuery = '';

  function saveProgress() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_e) {
      /* ignore quota errors */
    }
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* ---------- Crisp Inline SVG Icons (Zero Emoji UI Chrome) ---------- */
  var ICONS = {
    check: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
    arrowLeft: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg>',
    arrowRight: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>',
    book: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
    lab: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2v7.31"/><path d="M14 9.3V1.99"/><path d="M8.5 2h7"/><path d="M14 9.3a6.5 6.5 0 1 1-4 0"/><path d="M5.52 16h12.96"/></svg>',
    app: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2" width="12" height="20" rx="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>',
    globe: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>',
    compass: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>',
    layers: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>'
  };

  /* ---------- Theme Management ---------- */
  function applyTheme(theme) {
    state.theme = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', state.theme);
    var sun = document.getElementById('themeIconSun');
    var moon = document.getElementById('themeIconMoon');
    if (sun && moon) {
      sun.hidden = state.theme !== 'dark';
      moon.hidden = state.theme === 'dark';
    }
    saveProgress();
  }

  /* ---------- Progress Helpers ---------- */
  function getCompletedCount() {
    var count = 0;
    for (var i = 0; i < MODULES.length; i++) {
      if (state.completed[MODULES[i].id]) count++;
    }
    return count;
  }

  function getNextUnfinishedModule() {
    for (var i = 0; i < MODULES.length; i++) {
      if (!state.completed[MODULES[i].id]) return MODULES[i];
    }
    return MODULES[0];
  }

  function updateHeaderProgress() {
    var done = getCompletedCount();
    var total = MODULES.length;
    var el = document.getElementById('topProgressText');
    if (el) {
      el.textContent = done + ' / ' + total + ' פרקים';
    }
  }

  /* ---------- Sidebar Syllabus Rendering ---------- */
  function renderSidebar() {
    var nav = document.getElementById('syllabusList');
    if (!nav) return;

    var html = [];
    html.push(
      '<button type="button" class="nav-item ' + (currentRoute === 'overview' && !searchQuery ? 'is-active' : '') + '" data-nav="overview">' +
        '<span class="nav-num">' + ICONS.layers + '</span>' +
        '<span class="nav-title-wrap">מפת הקורס והתקדמות</span>' +
      '</button>'
    );

    html.push('<div class="nav-group-title">מסלול הלימוד (מהבסיס למתקדם)</div>');

    for (var i = 0; i < MODULES.length; i++) {
      var m = MODULES[i];
      var isDone = Boolean(state.completed[m.id]);
      var isActive = currentRoute === m.id && !searchQuery;
      html.push(
        '<button type="button" class="nav-item ' + (isActive ? 'is-active ' : '') + (isDone ? 'is-done' : '') + '" data-nav="' + m.id + '">' +
          '<span class="nav-num tabular-nums">' + (isDone ? ICONS.check : m.number) + '</span>' +
          '<span class="nav-title-wrap">' + escapeHtml(m.title.split(':')[0]) + '</span>' +
        '</button>'
      );
    }

    html.push('<div class="nav-group-title">כלי עזר</div>');
    html.push(
      '<button type="button" class="nav-item ' + (currentRoute === 'glossary' && !searchQuery ? 'is-active' : '') + '" data-nav="glossary">' +
        '<span class="nav-num">' + ICONS.book + '</span>' +
        '<span class="nav-title-wrap">מילון הארכיטקט (' + GLOSSARY.length + ' מושגים)</span>' +
      '</button>'
    );

    nav.innerHTML = html.join('');
  }

  /* ---------- Overview Bento View ---------- */
  function renderOverview() {
    var done = getCompletedCount();
    var total = MODULES.length;
    var pct = total > 0 ? Math.round((done / total) * 100) : 0;
    var resumeMod = getNextUnfinishedModule();
    var ctaLabel = done === 0
      ? 'התחל בפרק 1: ' + resumeMod.title.split(':')[0]
      : done === total
        ? 'חזרה לפרק 1 לסיבוב נוסף'
        : 'המשך לפרק ' + resumeMod.number + ': ' + resumeMod.title.split(':')[0];

    var cardsHtml = MODULES.map(function (m) {
      var isDone = Boolean(state.completed[m.id]);
      var tags = m.concepts.slice(0, 4).map(function (c) {
        return '<span class="concept-tag">' + escapeHtml(c) + '</span>';
      }).join('');
      return (
        '<article class="chapter-card ' + (m.spanClass || '') + ' ' + (isDone ? 'is-done' : '') + '" data-nav="' + m.id + '" role="button" tabindex="0">' +
          '<div>' +
            '<div class="chapter-card-top">' +
              '<span class="chapter-badge tabular-nums">' +
                (isDone ? ICONS.check + ' הושלם · פרק ' + m.number : 'פרק ' + m.number + ' · ' + escapeHtml(m.tag)) +
              '</span>' +
              '<span class="chapter-time tabular-nums">' + m.readMinutes + ' דק׳ קריאה ומעבדה</span>' +
            '</div>' +
            '<h3 class="chapter-card-title">' + escapeHtml(m.title) + '</h3>' +
            '<p class="chapter-card-desc">' + escapeHtml(m.subtitle) + '</p>' +
          '</div>' +
          '<div class="tag-row">' + tags + '</div>' +
        '</article>'
      );
    }).join('');

    return (
      '<section class="bento-overview" aria-label="פתיח הקורס">' +
        '<div class="bento-tile bento-hero">' +
          '<div>' +
            '<span class="hero-kicker">' + ICONS.compass + ' קורס אישי מבוסס פרויקט אמיתי</span>' +
            '<h1 class="hero-headline">איך תוכנה באמת עובדת — בלי לכתוב שורת קוד אחת</h1>' +
            '<p class="hero-lead">' +
              'בעידן ה-AI אין שום סיבה לשנן איפה שמים נקודה-פסיק. מה שכן נותן כוח עצום הוא להבין את <strong>הלוגיקה והארכיטקטורה</strong>: ' +
              'איך מידע זורם מהלחיצה אל הענן ובחזרה, למה דברים נשברים במקרי קצה, איך שומרים על אבטחה ופרטיות, ואיך רותמים מודלי AI בלי שידמיינו. ' +
              'נלמד הכל דרך פירוק אמיתי של האפליקציה שבנינו יחד — <strong>״אין כלום בבית״</strong> — בתוספת השלמות מדוגמאות גדולות כמו Waze, בנקים ו-Wolt.' +
            '</p>' +
          '</div>' +
          '<div class="hero-actions">' +
            '<button type="button" class="btn-primary" data-nav="' + resumeMod.id + '">' +
              '<span>' + escapeHtml(ctaLabel) + '</span>' +
              ICONS.arrowLeft +
            '</button>' +
            '<button type="button" class="btn-secondary" data-nav="glossary">' +
              ICONS.book +
              '<span>מילון הארכיטקט (' + GLOSSARY.length + ' מושגים)</span>' +
            '</button>' +
          '</div>' +
        '</div>' +

        '<div class="bento-tile bento-progress">' +
          '<div>' +
            '<div class="micro-label">ההתקדמות האישית שלך</div>' +
            '<div class="metric-big tabular-nums" style="margin-block-start:8px;">' + pct + '% <span style="font-size:1rem;font-weight:600;color:var(--text-secondary);">(' + done + ' מתוך ' + total + ' פרקים)</span></div>' +
            '<div class="meter-track"><div class="meter-fill" style="transform:scaleX(' + (pct / 100) + ');"></div></div>' +
            '<p style="margin:0;font-size:0.86rem;color:var(--text-secondary);">ההתקדמות נשמרת אוטומטית בדפדפן שלך. בכל פרק מחכים לך הסבר בגובה העיניים, מעבדה אינטראקטיבית ושתי שאלות חשיבה.</p>' +
          '</div>' +
          (done > 0
            ? '<div style="margin-block-start:12px;"><button type="button" id="resetProgressBtn" class="sim-btn" style="font-size:0.78rem;">איפוס סימוני התקדמות</button></div>'
            : '') +
        '</div>' +

        '<div class="bento-tile bento-tools">' +
          '<div>' +
            '<div class="micro-label">איך להפיק את המקסימום מהקורס</div>' +
            '<h2 style="font-size:1.08rem;margin-block:6px 8px;">לוגיקה ← דוגמה מהבית ← סימולציה בידיים</h2>' +
            '<p style="margin:0;font-size:0.88rem;color:var(--text-secondary);line-height:1.55;">' +
              'אל תדלג על קופסאות המעבדה בכל פרק — לחיצה על הכפתורים שם תמחיש לך ב-15 שניות מה שהסבר תיאורטי לוקח עשרה עמודים לתאר.' +
            '</p>' +
          '</div>' +
        '</div>' +
      '</section>' +

      '<div class="section-heading-row">' +
        '<h2 style="font-size:1.35rem;">תוכנית הקורס המלאה (8 פרקים)</h2>' +
        '<span class="micro-label tabular-nums">מהיסודות ועד חשיבת ארכיטקט</span>' +
      '</div>' +
      '<section class="chapters-bento" aria-label="רשימת פרקים">' + cardsHtml + '</section>'
    );
  }

  /* ---------- Lesson View ---------- */
  function buildQuizItemsHtml(mod) {
    return (mod.quiz || []).map(function (q, qIdx) {
      var qKey = mod.id + '_q' + qIdx;
      var chosen = state.quizAnswers[qKey];
      var answered = typeof chosen === 'number';
      var optsHtml = q.options.map(function (opt, oIdx) {
        var cls = 'quiz-opt';
        if (answered) {
          if (oIdx === q.correctIndex) cls += ' is-correct';
          else if (oIdx === chosen) cls += ' is-wrong';
        }
        return (
          '<button type="button" class="' + cls + '" data-quiz-key="' + qKey + '" data-opt="' + oIdx + '" data-correct="' + q.correctIndex + '">' +
            escapeHtml(opt) +
          '</button>'
        );
      }).join('');

      var explainHtml = answered
        ? '<div class="quiz-explain"><strong>' + (chosen === q.correctIndex ? 'תשובה נכונה — ' : 'כדאי לדייק — ') + '</strong>' + escapeHtml(q.explanation) + '</div>'
        : '';

      return (
        '<div class="quiz-q-card">' +
          '<p class="quiz-q-text tabular-nums">שאלה ' + (qIdx + 1) + ': ' + escapeHtml(q.question) + '</p>' +
          '<div class="quiz-options">' + optsHtml + '</div>' +
          explainHtml +
        '</div>'
      );
    }).join('');
  }

  function renderCallout(c) {
    if (!c) return '';
    var cls = c.kind === 'world' ? 'callout-world' : c.kind === 'tip' ? 'callout-tip' : 'callout-app';
    var icon = c.kind === 'world' ? ICONS.globe : c.kind === 'tip' ? ICONS.compass : ICONS.app;
    return (
      '<aside class="callout ' + cls + '">' +
        '<div class="callout-head">' + icon + '<span>' + escapeHtml(c.title) + '</span></div>' +
        '<p class="callout-body">' + escapeHtml(c.text) + '</p>' +
      '</aside>'
    );
  }

  function renderModuleView(mod) {
    var idx = MODULES.indexOf(mod);
    var prevMod = idx > 0 ? MODULES[idx - 1] : null;
    var nextMod = idx < MODULES.length - 1 ? MODULES[idx + 1] : null;
    var isDone = Boolean(state.completed[mod.id]);

    var takeawaysHtml = mod.takeaways.map(function (t) {
      return '<li>' + escapeHtml(t) + '</li>';
    }).join('');

    var sectionsHtml = mod.sections.map(function (sec, sIdx) {
      var pHtml = (sec.paragraphs || []).map(function (p) {
        return '<p class="prose-p">' + escapeHtml(p) + '</p>';
      }).join('');

      var bHtml = sec.bullets
        ? '<ul class="prose-list">' + sec.bullets.map(function (b) { return '<li>' + b + '</li>'; }).join('') + '</ul>'
        : '';

      var flowHtml = sec.flow
        ? '<div class="flow-diagram">' + sec.flow.map(function (f) {
            return (
              '<div class="flow-step">' +
                '<span class="flow-step-num tabular-nums">' + escapeHtml(f.num) + '</span>' +
                '<span class="flow-step-title">' + escapeHtml(f.title) + '</span>' +
                '<span class="flow-step-desc">' + escapeHtml(f.desc) + '</span>' +
              '</div>'
            );
          }).join('') + '</div>'
        : '';

      var tableHtml = sec.table
        ? '<div class="compare-table-wrap"><table class="compare-table"><thead><tr>' +
            sec.table.headers.map(function (h) { return '<th>' + escapeHtml(h) + '</th>'; }).join('') +
          '</tr></thead><tbody>' +
            sec.table.rows.map(function (r) {
              return '<tr>' + r.map(function (cell) { return '<td>' + escapeHtml(cell) + '</td>'; }).join('') + '</tr>';
            }).join('') +
          '</tbody></table></div>'
        : '';

      return (
        '<section class="lesson-section">' +
          '<h2><span class="section-index-pill tabular-nums">' + (sIdx + 1) + '</span><span>' + escapeHtml(sec.title) + '</span></h2>' +
          pHtml +
          flowHtml +
          bHtml +
          tableHtml +
          renderCallout(sec.callout) +
        '</section>'
      );
    }).join('');

    return (
      '<article class="lesson-article">' +
        '<header class="lesson-header">' +
          '<div class="lesson-eyebrow">' +
            '<span class="chapter-badge tabular-nums">פרק ' + mod.number + ' מתוך ' + MODULES.length + ' · ' + escapeHtml(mod.tag) + '</span>' +
            '<span class="chapter-time tabular-nums">' + mod.readMinutes + ' דק׳ קריאה והתנסות</span>' +
          '</div>' +
          '<h1 class="lesson-title">' + escapeHtml(mod.title) + '</h1>' +
          '<p class="lesson-subtitle">' + escapeHtml(mod.subtitle) + '</p>' +
          '<div class="takeaways-box">' +
            '<div class="takeaways-title">בשלוש שורות — מה תיקח מהפרק הזה:</div>' +
            '<ul class="takeaways-list">' + takeawaysHtml + '</ul>' +
          '</div>' +
        '</header>' +

        sectionsHtml +

        '<section class="sim-card" id="simMount" data-sim-type="' + escapeHtml(mod.simulator.type) + '">' +
          '<div class="sim-header">' +
            '<div>' +
              '<span class="sim-badge">' + ICONS.lab + ' מעבדה אינטראקטיבית</span>' +
              '<h2 class="sim-title">' + escapeHtml(mod.simulator.title) + '</h2>' +
            '</div>' +
          '</div>' +
          '<p class="sim-desc">' + escapeHtml(mod.simulator.description) + '</p>' +
          '<div id="simInteractiveBody"></div>' +
        '</section>' +

        '<section class="quiz-section" aria-label="בדיקת הבנה">' +
          '<div class="sim-badge" style="margin-block-end:8px;">בדיקת הבנה קצרה</div>' +
          '<h2 style="font-size:1.22rem;margin-block-end:12px;">שתי שאלות חשיבה לפני שממשיכים</h2>' +
          '<div id="quizItemsMount">' + buildQuizItemsHtml(mod) + '</div>' +
        '</section>' +

        '<footer class="lesson-footer-nav">' +
          '<div>' +
            (prevMod
              ? '<button type="button" class="btn-secondary" data-nav="' + prevMod.id + '">' + ICONS.arrowRight + '<span>לפרק ' + prevMod.number + '</span></button>'
              : '<button type="button" class="btn-secondary" data-nav="overview">' + ICONS.arrowRight + '<span>חזרה למפת הקורס</span></button>') +
          '</div>' +
          '<div style="display:flex;flex-wrap:wrap;gap:10px;">' +
            '<button type="button" class="btn-secondary" id="toggleDoneBtn" data-mod-id="' + mod.id + '">' +
              ICONS.check +
              '<span>' + (isDone ? 'מסומן כהושלם (בטל סימון)' : 'סמן פרק כהושלם') + '</span>' +
            '</button>' +
            (nextMod
              ? '<button type="button" class="btn-primary" id="completeAndNextBtn" data-mod-id="' + mod.id + '" data-next-id="' + nextMod.id + '">' +
                  '<span>סיים והמשך לפרק ' + nextMod.number + '</span>' + ICONS.arrowLeft +
                '</button>'
              : '<button type="button" class="btn-primary" id="completeAndNextBtn" data-mod-id="' + mod.id + '" data-next-id="glossary">' +
                  '<span>סיים קורס ועבור למילון הארכיטקט</span>' + ICONS.arrowLeft +
                '</button>') +
          '</div>' +
        '</footer>' +
      '</article>'
    );
  }

  /* ---------- Glossary & Instant Search View ---------- */
  function renderGlossaryOrSearch(queryText) {
    var q = (queryText || '').trim().toLowerCase();

    var matchedGlossary = GLOSSARY.filter(function (g) {
      if (!q) return true;
      return (
        g.he.toLowerCase().includes(q) ||
        g.en.toLowerCase().includes(q) ||
        g.def.toLowerCase().includes(q) ||
        g.inApp.toLowerCase().includes(q)
      );
    });

    var matchedModules = !q
      ? []
      : MODULES.filter(function (m) {
          var hay = (
            m.title + ' ' +
            m.subtitle + ' ' +
            m.concepts.join(' ') + ' ' +
            m.sections.map(function (s) { return s.title + ' ' + (s.paragraphs || []).join(' '); }).join(' ')
          ).toLowerCase();
          return hay.includes(q);
        });

    var modResultsHtml = q
      ? (matchedModules.length > 0
          ? '<div style="margin-block-end:28px;">' +
              '<div class="section-heading-row"><h2 style="font-size:1.2rem;">פרקים תואמים לחיפוש (' + matchedModules.length + ')</h2></div>' +
              '<div class="chapters-bento">' +
                matchedModules.map(function (m) {
                  return (
                    '<article class="chapter-card" data-nav="' + m.id + '" role="button" tabindex="0">' +
                      '<div>' +
                        '<span class="chapter-badge tabular-nums">פרק ' + m.number + ' · ' + escapeHtml(m.tag) + '</span>' +
                        '<h3 class="chapter-card-title" style="margin-block-start:8px;">' + escapeHtml(m.title) + '</h3>' +
                        '<p class="chapter-card-desc">' + escapeHtml(m.subtitle) + '</p>' +
                      '</div>' +
                    '</article>'
                  );
                }).join('') +
              '</div>' +
            '</div>'
          : '')
      : '';

    var glossaryCards = matchedGlossary.map(function (g) {
      return (
        '<article class="glossary-card">' +
          '<div class="glossary-term-row">' +
            '<span class="glossary-term-he">' + escapeHtml(g.he) + '</span>' +
            '<span class="glossary-term-en" dir="ltr">' + escapeHtml(g.en) + '</span>' +
          '</div>' +
          '<p class="glossary-def">' + escapeHtml(g.def) + '</p>' +
          '<p class="glossary-in-app"><strong>באין כלום בבית:</strong> ' + escapeHtml(g.inApp) + '</p>' +
        '</article>'
      );
    }).join('');

    return (
      '<div class="lesson-article" style="max-width:1000px;">' +
        '<header class="lesson-header">' +
          '<span class="hero-kicker">' + ICONS.book + ' מילון המושגים המעשי</span>' +
          '<h1 class="lesson-title">' + (q ? 'תוצאות חיפוש עבור "' + escapeHtml(queryText) + '"' : 'מילון הארכיטקט — כל המושגים בעברית פשוטה') + '</h1>' +
          '<p class="lesson-subtitle" style="margin-block-end:0;">' +
            (q
              ? 'נמצאו ' + matchedModules.length + ' פרקים ו-' + matchedGlossary.length + ' מושגים במילון.'
              : 'כל המונחים שזורקים בעולם הפיתוח וה-AI — מתורגמים להיגיון פשוט ולמקום המדויק שבו הם פועלים באפליקציה שלך.') +
          '</p>' +
        '</header>' +
        modResultsHtml +
        (matchedGlossary.length > 0
          ? '<div class="glossary-grid">' + glossaryCards + '</div>'
          : '<div class="lesson-section"><p class="prose-p" style="margin:0;">לא נמצאו מושגים התואמים לחיפוש זה. נסה מילה קצרה יותר כמו "סנכרון", "Cache" או "API".</p></div>') +
      '</div>'
    );
  }

  /* ==========================================================================
     8 Interactive Logic Simulators
     ========================================================================== */

  function mountSimulator(type) {
    var root = document.getElementById('simInteractiveBody');
    if (!root) return;

    if (type === 'state-ui') return mountStateUiSim(root);
    if (type === 'data-model') return mountDataModelSim(root);
    if (type === 'sync-lab') return mountSyncLabSim(root);
    if (type === 'etl-pipeline') return mountEtlSim(root);
    if (type === 'security-xray') return mountSecuritySim(root);
    if (type === 'ai-agent') return mountAiAgentSim(root);
    if (type === 'pwa-cache') return mountPwaCacheSim(root);
    if (type === 'architect-triage') return mountTriageSim(root);
  }

  /* Simulator 1: State -> UI */
  function mountStateUiSim(root) {
    var simState = {
      catalog: [
        { id: 'item_001', name: 'מלפפון', unit: 'ק"ג' },
        { id: 'item_066', name: 'חלב 3%', unit: "יח'" },
        { id: 'c_bday4', name: 'נרות יום הולדת', unit: "יח'", isOneTime: true }
      ],
      list: {
        item_066: { qty: 2, isPurchased: false }
      }
    };

    function render() {
      var cartIds = Object.keys(simState.list);
      var homeHtml = simState.catalog.map(function (it) {
        var entry = simState.list[it.id];
        return (
          '<div class="mini-ui-item ' + (entry ? 'is-in-cart' : '') + '">' +
            '<span><strong>' + escapeHtml(it.name) + '</strong>' + (it.isOneTime ? ' <small>(חד-פעמי)</small>' : '') + '</span>' +
            '<span class="tabular-nums">' + (entry ? 'בעגלה: ' + entry.qty + ' ' + it.unit : 'לא מסומן') + '</span>' +
          '</div>'
        );
      }).join('');

      var superHtml = cartIds.length === 0
        ? '<div style="font-size:0.84rem;color:var(--text-secondary);">העגלה ריקה כרגע.</div>'
        : cartIds.map(function (id) {
            var it = simState.catalog.find(function (x) { return x.id === id; });
            var e = simState.list[id];
            return (
              '<div class="mini-ui-item is-in-cart ' + (e.isPurchased ? 'is-done' : '') + '">' +
                '<span>' + escapeHtml(it ? it.name : id) + ' (' + e.qty + ')</span>' +
                '<span>' + (e.isPurchased ? 'נאסף לעגלה' : 'ממתין במדף') + '</span>' +
              '</div>'
            );
          }).join('');

      root.innerHTML =
        '<div class="sim-controls">' +
          '<button type="button" class="sim-btn" data-act="toggle-cucumber">' + (simState.list.item_001 ? 'הסר מלפפון מהרשימה' : 'הוסף מלפפון לרשימה') + '</button>' +
          '<button type="button" class="sim-btn" data-act="milk-plus">כמות חלב +1</button>' +
          '<button type="button" class="sim-btn" data-act="milk-collect">' + (simState.list.item_066 && simState.list.item_066.isPurchased ? 'החזר חלב למדף' : 'סמן חלב כנאסף בסופר') + '</button>' +
          '<button type="button" class="sim-btn" data-act="toggle-candles">' + (simState.list.c_bday4 ? 'סיום קנייה (מחיקת חד-פעמי)' : 'הוסף נרות (חד-פעמי)') + '</button>' +
        '</div>' +
        '<div class="sim-grid-2">' +
          '<div class="sim-pane">' +
            '<div class="sim-pane-label"><span>מקור האמת היחיד בזיכרון (State JSON)</span><span class="tabular-nums">items: ' + cartIds.length + '</span></div>' +
            '<pre class="code-xray">' + escapeHtml(JSON.stringify(simState.list, null, 2)) + '</pre>' +
          '</div>' +
          '<div class="sim-pane">' +
            '<div class="sim-pane-label"><span>המסכים המוקרנים אוטומטית</span><span class="tabular-nums">בועת סל: ' + cartIds.length + '</span></div>' +
            '<div style="font-size:0.78rem;font-weight:700;margin-block-end:4px;color:var(--text-secondary);">מסך בית (CatalogView):</div>' +
            homeHtml +
            '<div style="font-size:0.78rem;font-weight:700;margin-block:10px 4px;color:var(--text-secondary);">מסך סופר (SuperView):</div>' +
            superHtml +
          '</div>' +
        '</div>';

      root.querySelectorAll('[data-act]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var act = btn.getAttribute('data-act');
          if (act === 'toggle-cucumber') {
            if (simState.list.item_001) delete simState.list.item_001;
            else simState.list.item_001 = { qty: 1.5, isPurchased: false };
          } else if (act === 'milk-plus') {
            if (!simState.list.item_066) simState.list.item_066 = { qty: 1, isPurchased: false };
            else simState.list.item_066.qty += 1;
          } else if (act === 'milk-collect') {
            if (!simState.list.item_066) simState.list.item_066 = { qty: 1, isPurchased: true };
            else simState.list.item_066.isPurchased = !simState.list.item_066.isPurchased;
          } else if (act === 'toggle-candles') {
            if (simState.list.c_bday4) delete simState.list.c_bday4;
            else simState.list.c_bday4 = { qty: 1, isPurchased: false };
          }
          render();
        });
      });
    }
    render();
  }

  /* Simulator 2: NoSQL vs SQL & ID stability */
  function mountDataModelSim(root) {
    var mode = 'nosql';
    var milkName = 'חלב 3%';

    function render() {
      var leftCode = mode === 'nosql'
        ? '// families/meir/catalog/item_066\n{\n  "id": "item_066",\n  "name": "' + milkName + '",\n  "image": "./products/pencil/milk-3.webp"\n}\n\n// families/meir/list/item_066\n{\n  "itemId": "item_066",\n  "qty": 2,\n  "addedBy": "יוני"\n}'
        : '-- טבלת חשבונות בנק (SQL)\nACCOUNT_ID | OWNER | BALANCE\n10492      | יוני   | 4,500 ₪\n20981      | סופר  | 91,200 ₪\n\n-- טרנזקציה אטומית (הכל או כלום):\nBEGIN TRANSACTION;\n  UPDATE accounts SET balance = balance - 240 WHERE id = 10492;\n  UPDATE accounts SET balance = balance + 240 WHERE id = 20981;\nCOMMIT;';

      var rightNote = mode === 'nosql'
        ? 'שים לב: בעגלה (list) לא כתוב השם "' + milkName + '", אלא רק המזהה הקבוע item_066. לכן כששינינו את השם של המוצר, העגלה לא נשברה ולא התאפסה — היא מיד שואבת את השם החדש לפי תעודת הזהות!'
        : 'במסד טבלאי (SQL) כל שורה חייבת לעמוד בחוקי טבלה קשיחים, ואפשר לנעול שתי טבלאות יחד בתוך BEGIN...COMMIT כך שלעולם לא יירד כסף מצד אחד בלי להיכנס לצד השני.';

      root.innerHTML =
        '<div class="sim-controls">' +
          '<button type="button" class="sim-btn ' + (mode === 'nosql' ? 'is-active' : '') + '" data-m="nosql">המודל שלנו: מסמכי NoSQL (Firestore)</button>' +
          '<button type="button" class="sim-btn ' + (mode === 'sql' ? 'is-active' : '') + '" data-m="sql">השלמה מהבנק: טבלאות SQL וטרנזקציה</button>' +
          (mode === 'nosql'
            ? '<button type="button" class="sim-btn" data-rename="1">שנה שם מוצר בקטלוג (בדוק שהעגלה לא נשברת)</button>'
            : '') +
        '</div>' +
        '<div class="sim-grid-2">' +
          '<div class="sim-pane">' +
            '<div class="sim-pane-label"><span>מבנה הנתונים מאחורי הקלעים</span></div>' +
            '<pre class="code-xray">' + escapeHtml(leftCode) + '</pre>' +
          '</div>' +
          '<div class="sim-pane">' +
            '<div class="sim-pane-label"><span>מה המשמעות הלוגית?</span></div>' +
            '<p style="margin:0 0 10px;font-size:0.9rem;line-height:1.6;">' + escapeHtml(rightNote) + '</p>' +
            (mode === 'nosql'
              ? '<div class="mini-ui-item is-in-cart"><span>תצוגה בעגלה כרגע: <strong>' + escapeHtml(milkName) + '</strong></span><span class="tabular-nums">כמות: 2 (ID: item_066)</span></div>'
              : '<div class="mini-ui-item is-in-cart"><span>סטטוס העברה בנקאית</span><span>אטומי 100% (ACID)</span></div>') +
          '</div>' +
        '</div>';

      root.querySelectorAll('[data-m]').forEach(function (b) {
        b.addEventListener('click', function () {
          mode = b.getAttribute('data-m');
          render();
        });
      });
      var ren = root.querySelector('[data-rename]');
      if (ren) {
        ren.addEventListener('click', function () {
          milkName = milkName === 'חלב 3%' ? 'חלב טרי בקרטון 3%' : 'חלב 3%';
          render();
        });
      }
    }
    render();
  }

  /* Simulator 3: Two-Phone Supermarket Sync Lab */
  function mountSyncLabSim(root) {
    var scenarios = [
      {
        label: '1. סנכרון רגיל ומהיר',
        phoneA: 'מסמן "קוטג׳ נאסף" ← נהיה ירוק ב-0ms (אופטימי)',
        cloud: 'Firestore מקבל עדכון תוך 160ms ושומר',
        phoneB: 'המאזין החי מקבל דחיפה תוך 240ms ← קוטג׳ יורד ל"בעגלה"',
        note: 'כשהמסך דולק והקליטה תקינה, צינור ה-WebSocket פתוח משני הצדדים והסנכרון מרגיש מיידי כמו קסם.'
      },
      {
        label: '2. הבאג בסופר: מסך כבוי בכיס (חיבור זומבי)',
        phoneA: 'מסמן 5 מוצרים כנאספו ← נשלח לענן בהצלחה',
        cloud: 'הענן מעודכן לגמרי (5 מוצרים בעגלה)',
        phoneB: 'התעורר מהכיס אחרי דקה ליד המקררים: הצינור קפא בשקט ← עדיין מציג את הזיכרון הישן!',
        note: 'זה בדיוק מה שקרה לכם! מערכת ההפעלה הקפיאה את הדפדפן בכיס, הקליטה התחלפה, והמאזין הישן לא ידע שהוא מנותק — ולכן גם לא נרשמה שגיאה בלוג!'
      },
      {
        label: '3. התיקון שלנו: זיהוי התעוררות + משיכה מהשרת',
        phoneA: 'מסמן 5 מוצרים כנאספו',
        cloud: 'הענן מחזיק את האמת המעודכנת',
        phoneB: 'מזהה שהמסך חזר משינה (>15 שנ׳) ← מחבר צינור חדש + מריץ getDocsFromServer ← מסונכרן ב-100%!',
        note: 'במקום לסמוך על הצינור הרדום, כל חזרה לקדמת המסך מאלצת שליפה טרייה ישירות מהשרת וכפתור "רענון" נותן גיבוי בלחיצה.'
      },
      {
        label: '4. עריכה במקביל של שניכם (Patch נקודתי)',
        phoneA: 'משנה רק הערה: patchEntry({ notes: "2 קרטונים" })',
        cloud: 'ממזג את שני השדות על אותו מסמך בלי לדרוס!',
        phoneB: 'באותה שנייה מסמנת: patchEntry({ isPurchased: true })',
        note: 'בזכות שליחת השדה הבודד שהשתנה (Patch) במקום שליחת כל הרשימה מחדש, אף אחד מכם לא מוחק את הפעולה של השני.'
      }
    ];
    var idx = 0;

    function render() {
      var s = scenarios[idx];
      root.innerHTML =
        '<div class="sim-controls">' +
          scenarios.map(function (sc, i) {
            return '<button type="button" class="sim-btn ' + (i === idx ? 'is-active' : '') + '" data-sc="' + i + '">' + escapeHtml(sc.label) + '</button>';
          }).join('') +
        '</div>' +
        '<div class="flow-diagram" style="margin-block:0;">' +
          '<div class="flow-step"><span class="flow-step-num">טלפון א׳ (אתה)</span><span class="flow-step-desc" style="color:var(--text-primary);font-size:0.87rem;">' + escapeHtml(s.phoneA) + '</span></div>' +
          '<div class="flow-step"><span class="flow-step-num">הענן (Firestore)</span><span class="flow-step-desc" style="color:var(--text-primary);font-size:0.87rem;">' + escapeHtml(s.cloud) + '</span></div>' +
          '<div class="flow-step"><span class="flow-step-num">טלפון ב׳ (אשתך)</span><span class="flow-step-desc" style="color:var(--text-primary);font-size:0.87rem;">' + escapeHtml(s.phoneB) + '</span></div>' +
        '</div>' +
        '<div class="sim-status-note">' + escapeHtml(s.note) + '</div>';

      root.querySelectorAll('[data-sc]').forEach(function (b) {
        b.addEventListener('click', function () {
          idx = Number(b.getAttribute('data-sc'));
          render();
        });
      });
    }
    render();
  }

  /* Simulator 4: Supermarket Price ETL Pipeline */
  function mountEtlSim(root) {
    var stages = [
      {
        label: 'שלב 1: XML גולמי ומבולגן מהרשתות',
        rows: [
          'רמי לוי תלפיות: "גבינה צהובה עמק 400 גרם" — 19.60 ₪',
          'יוחננוף תלפיות: "עמק פרוס (מחיר ל-100 גרם)" — 5.10 ₪',
          'רמי לוי גוש עציון: "מבצע שמן זית 15 ₪ — למחזיקי כרטיס אשראי מועדון בלבד!" (רגיל: 37.90 ₪)',
          'סניף דוגמה: "שמן זית כתית 750 מ״ל" — 0.38 ₪ (טעות הקלדה בקופה!)',
          'אושר עד ב-00:45 בלילה: 0 קבצים בשרת (רוטציית חצות)'
        ],
        note: 'אם היינו מציגים את הנתונים הגולמיים כמו שהם — ההשוואה הייתה מטעה לחלוטין!'
      },
      {
        label: 'שלב 2: נרמול יחידות מידה לאותו בסיס',
        rows: [
          'רמי לוי תלפיות: 19.60 ₪ ל-400 גרם ← מתורגם ל-4.90 ₪ ל-100 גרם (ולאריזת קנייה אחידה)',
          'יוחננוף תלפיות: 5.10 ₪ ל-100 גרם ← בסיס אחיד ובר-השוואה!',
          'רמי לוי גוש עציון: ממתין לסינון מבצעים...',
          'סניף דוגמה: 0.38 ₪ לבקבוק 750 מ״ל — ממתין לבדיקת חריגים...',
          'אושר עד: ממתין להשלמת גיבוי...'
        ],
        note: 'כל מוצר עובר נוסחת נרמול ל-100 גרם / 100 מ״ל / יחידה כדי להשוות תפוחים לתפוחים.'
      },
      {
        label: 'שלב 3: סינון אשראי/מועדון, טעויות הקלדה וגיבוי חצות',
        rows: [
          'גבינה צהובה: רמי לוי 19.60 ₪ מול יוחננוף 20.40 ₪ (תקין)',
          'מבצע אשראי מועדון ברמי לוי ← נפסל! נלקח המחיר הרגיל לכלל הלקוחות (37.90 ₪)',
          'טעות הקלדה 0.38 ₪ ← נפסלה אוטומטית! (סטייה קיצונית מחציון הסניפים 38.50 ₪)',
          'אושר עד ← הריצה הוזזה ל-08:30 בבוקר (ואם חסר קובץ, נשמר הציטוט התקין האחרון)'
        ],
        note: 'כך בנינו ב-fetch-prices.mjs כיסוי של 209 מוצרים אמינים מתוך הקטלוג בלי רעשי רקע.'
      }
    ];
    var step = 0;

    function render() {
      var cur = stages[step];
      root.innerHTML =
        '<div class="sim-controls">' +
          stages.map(function (st, i) {
            return '<button type="button" class="sim-btn ' + (i === step ? 'is-active' : '') + '" data-st="' + i + '">' + escapeHtml(st.label) + '</button>';
          }).join('') +
        '</div>' +
        '<div class="sim-pane">' +
          cur.rows.map(function (r) {
            return '<div class="mini-ui-item"><span>' + escapeHtml(r) + '</span></div>';
          }).join('') +
        '</div>' +
        '<div class="sim-status-note">' + escapeHtml(cur.note) + '</div>';

      root.querySelectorAll('[data-st]').forEach(function (b) {
        b.addEventListener('click', function () {
          step = Number(b.getAttribute('data-st'));
          render();
        });
      });
    }
    render();
  }

  /* Simulator 5: Security X-Ray */
  function mountSecuritySim(root) {
    var cases = [
      {
        label: 'שיתוף קישור עם מפתח #ai=...',
        wire: 'GET /family-shopping/?family=f_8x92kLp HTTP/2\nHost: yonimeir.github.io\n\n// שים לב: המקטע #ai=AIza... הוסר ע"י הדפדפן ולא נשלח על הכבל!',
        verdict: 'פרטיות מלאה: השרת של GitHub מעולם לא ראה את מפתח ה-Gemini שלך. רק הדפדפן במכשיר של אשתך פיענח אותו ומחק מיד את ה-# משורת הכתובת.'
      },
      {
        label: 'בן משפחה מוסיף מוצר לעגלה',
        wire: 'Firestore Write: /families/f_8x92kLp/list/item_001\nAuth UID: uid_yoni_phone (רשום תחת members)',
        verdict: 'מאושר ע"י firestore.rules: הפונקציה isMember(fid) אימתה שהמכשיר חבר במשפחה הספציפית.'
      },
      {
        label: 'פורץ מנסה לשלוף רשימת כל המשפחות',
        wire: 'Firestore List Collection: /families\nAuth UID: uid_attacker_99',
        verdict: 'נחסם בשרת (PERMISSION_DENIED)! ב-firestore.rules מוגדר get ליחיד בלבד ולעולם לא list על אוסף המשפחות.'
      },
      {
        label: 'ניסיון לקרוא טוקן Push של מכשיר אחר',
        wire: 'Firestore Read: /families/f_8x92kLp/pushTokens/other_device\nAuth UID: uid_attacker_99',
        verdict: 'נחסם בשרת (PERMISSION_DENIED)! טוקן Push נעול לחלוטין ל-UID של בעל המכשיר שיצר אותו בלבד.'
      }
    ];
    var idx = 0;

    function render() {
      var c = cases[idx];
      root.innerHTML =
        '<div class="sim-controls">' +
          cases.map(function (cs, i) {
            return '<button type="button" class="sim-btn ' + (i === idx ? 'is-active' : '') + '" data-sec="' + i + '">' + escapeHtml(cs.label) + '</button>';
          }).join('') +
        '</div>' +
        '<div class="sim-grid-2">' +
          '<div class="sim-pane">' +
            '<div class="sim-pane-label"><span>מה באמת עובר ברשת אל השרת</span></div>' +
            '<pre class="code-xray">' + escapeHtml(c.wire) + '</pre>' +
          '</div>' +
          '<div class="sim-pane">' +
            '<div class="sim-pane-label"><span>פסיקת השומר בשרת</span></div>' +
            '<p style="margin:0;font-size:0.92rem;line-height:1.65;">' + escapeHtml(c.verdict) + '</p>' +
          '</div>' +
        '</div>';

      root.querySelectorAll('[data-sec]').forEach(function (b) {
        b.addEventListener('click', function () {
          idx = Number(b.getAttribute('data-sec'));
          render();
        });
      });
    }
    render();
  }

  /* Simulator 6: AI Agent + Guardrails */
  function mountAiAgentSim(root) {
    var cmds = [
      {
        label: '״תוסיף חלב וביצים״',
        json: '{\n  "isRecipeOrMeal": false,\n  "reply": "הוספתי חלב 3% וביצים לרשימה.",\n  "actions": [\n    { "kind": "add_existing", "itemId": "item_066", "qty": 2 },\n    { "kind": "add_existing", "itemId": "item_067", "qty": 1 }\n  ]\n}',
        guard: 'מסלול מהיר (ללא עצירה): 2 מוצרים בלבד, שניהם קיימים בקטלוג וזו לא בקשת מתכון ← מתבצע מיד עם כפתור "ביטול ↩".'
      },
      {
        label: '״מצרכים למרק ירקות ל-10 סועדים״',
        json: '{\n  "isRecipeOrMeal": true,\n  "reply": "הכנתי מצרכים וכמויות למרק ירקות ל-10 סועדים:",\n  "actions": [\n    { "kind": "add_existing", "itemId": "item_013", "qty": 2, "note": "גזר למרק" },\n    { "kind": "add_existing", "itemId": "item_010", "qty": 1, "note": "תפו״א" },\n    { "kind": "add_existing", "itemId": "item_014", "qty": 1.5 },\n    { "kind": "add_existing", "itemId": "item_008", "qty": 1 },\n    { "kind": "add_existing", "itemId": "item_032", "qty": 1 }\n  ]\n}',
        guard: 'עצירה במסך אישור (shouldRequireConfirmation = true)! בגלל שמדובר במתכון ומעל 4 פריטים, נפתחת רשימת סימון כדי שתוריד מה שכבר יש בבית לפני ההוספה.'
      },
      {
        label: '״תוסיף אבקת מאצ׳ה״ (לא בקטלוג)',
        json: '{\n  "isRecipeOrMeal": false,\n  "reply": "הוספתי אבקת מאצ׳ה כמוצר חדש.",\n  "actions": [\n    {\n      "kind": "create_and_add",\n      "name": "אבקת מאצ׳ה",\n      "categoryId": "snacks_drinks",\n      "unit": "יח\'",\n      "qty": 1\n    }\n  ]\n}',
        guard: 'עצירה לאישור יצירת מוצר חדש (חד-פעמי כברירת מחדל). אם כבר קנית אותו בעבר ותאשר שמירה לקטלוג הקבוע — מופעל אוטומטית צייר איורי העיפרון ברקע!'
      }
    ];
    var idx = 0;

    function render() {
      var c = cmds[idx];
      root.innerHTML =
        '<div class="sim-controls">' +
          cmds.map(function (cm, i) {
            return '<button type="button" class="sim-btn ' + (i === idx ? 'is-active' : '') + '" data-ai="' + i + '">' + escapeHtml(cm.label) + '</button>';
          }).join('') +
        '</div>' +
        '<div class="sim-grid-2">' +
          '<div class="sim-pane">' +
            '<div class="sim-pane-label"><span>פלט ה-JSON Schema החתום מהמודל</span></div>' +
            '<pre class="code-xray">' + escapeHtml(c.json) + '</pre>' +
          '</div>' +
          '<div class="sim-pane">' +
            '<div class="sim-pane-label"><span>החלטת מעקה הבטיחות (קוד דטרמיניסטי)</span></div>' +
            '<p style="margin:0;font-size:0.92rem;line-height:1.65;">' + escapeHtml(c.guard) + '</p>' +
          '</div>' +
        '</div>';

      root.querySelectorAll('[data-ai]').forEach(function (b) {
        b.addEventListener('click', function () {
          idx = Number(b.getAttribute('data-ai'));
          render();
        });
      });
    }
    render();
  }

  /* Simulator 7: PWA, Cache & Push Flow */
  function mountPwaCacheSim(root) {
    var flows = [
      {
        label: 'פתיחת האפליקציה עם קליטה',
        steps: [
          '1. index.html ← נבדק מול הרשת (Network-First) כדי לוודא שאתה בגרסה החדשה ביותר.',
          '2. קובצי הקוד והאיורים ← נטענים מהמטמון המקומי (Cache) באפס זמן.',
          '3. הרשימה המשפחתית ← מוצגת מיד מהמטמון ומתעדכנת מול Firestore תוך עשיריות שנייה.'
        ]
      },
      {
        label: 'פתיחה במעלית ללא אינטרנט',
        steps: [
          '1. sw.js מזהה שאין רשת תוך שניות בודדות ומגיש את index.html מהמחסן המקומי.',
          '2. כל 230 מוצרי הקטלוג והעגלה האחרונה נפתחים כרגיל לגמרי!',
          '3. סימון מוצרים נשמר בתור מקומי במכשיר ויישלח אוטומטית כשתצא מהמעלית.'
        ]
      },
      {
        label: 'דקה אחרי ששחררנו פיצ׳ר חדש',
        steps: [
          '1. GitHub Actions בנה קובץ חדש עם טביעת אצבע חדשה: index-22e0uanx.js.',
          '2. בפתיחה הבאה הטלפון מוריד את index.html המעודכן, רואה שם קובץ שלא קיים במחסן שלו, ומוריד מיד את הקוד החדש.',
          '3. אפס צורך למחוק ולהתקין מחדש!'
        ]
      },
      {
        label: 'הודעת צ׳אט לטלפון סגור בכיס (Push)',
        steps: [
          '1. הטלפון שלך בסופר שולח את ההודעה ל-Firestore וגם מעיר את שרתון הענן שלנו (push-worker).',
          '2. push-worker חותם קריפטוגרפית על ההתראה ושולח אותה למרכזיית FCM של גוגל / אפל.',
          '3. מערכת ההפעלה בטלפון של אשתך מדליקה את המסך ומציגה את ההודעה גם כשהדפדפן סגור!'
        ]
      }
    ];
    var idx = 0;

    function render() {
      var f = flows[idx];
      root.innerHTML =
        '<div class="sim-controls">' +
          flows.map(function (fl, i) {
            return '<button type="button" class="sim-btn ' + (i === idx ? 'is-active' : '') + '" data-pw="' + i + '">' + escapeHtml(fl.label) + '</button>';
          }).join('') +
        '</div>' +
        '<div class="sim-pane">' +
          f.steps.map(function (s) {
            return '<div class="mini-ui-item"><span>' + escapeHtml(s) + '</span></div>';
          }).join('') +
        '</div>';

      root.querySelectorAll('[data-pw]').forEach(function (b) {
        b.addEventListener('click', function () {
          idx = Number(b.getAttribute('data-pw'));
          render();
        });
      });
    }
    render();
  }

  /* Simulator 8: Architect Bug Triage */
  function mountTriageSim(root) {
    var bugs = [
      {
        title: '״בחלון עריכת מוצר מופיעים רק אימוג׳ים של מחלקות בלי השם שלהן״',
        layer: 'קומה 1 — תצוגה וממשק (UI / Component)',
        fix: 'הנתונים של שם המחלקה כבר קיימים בזיכרון! רק הקומפוננטה EditItemSheet השתמשה במצב קומפקטי שהסתיר את הטקסט. הפתרון: הצגת אייקון + שם ב-2 עמודות.'
      },
      {
        title: '״החלפנו את האיור של החומץ לבקבוק צהוב, אבל בטלפון עדיין רואים את הבקבוק השקוף הישן״',
        layer: 'קומה 2 — מטמון דפדפן (Cache Busting)',
        fix: 'הקובץ בשרת אמנם הוחלף, אבל הדפדפן בטלפון זכר את השם הישן מהמטמון. הפתרון: שינוי שם הקובץ ל-vinegar-5.webp (או הוספת ?v=2) מאלץ הורדה טרייה מיד.'
      },
      {
        title: '״סימנו בסופר מוצרים שאספנו, אבל בין שני הטלפונים הרשימה הפסיקה להתעדכן״',
        layer: 'קומה 4 — רשת וחיבור חי (Real-Time Sync)',
        fix: 'צינור ה-WebSocket נרדם כשהטלפון היה בכיס עם קליטה מקרטעת. הפתרון: זיהוי חזרה משינה + משיכה ישירה מהשרת (getDocsFromServer).'
      },
      {
        title: '״הסקריפט זיהה 226 מוצרים במקום 229 — שלושה מוצרים נעלמו בבדיקה״',
        layer: 'קומה 5 — מקרה קצה בנתונים (Data Edge Case)',
        fix: 'בשלושת המוצרים החסרים הופיעו גרשיים בתוך השם בעברית: סכו"ם ו-1 ק"ג! הפתרון: פענוח JSON תקני שמטפל בתווי בריחה (Escaped Quotes).'
      }
    ];
    var idx = 0;

    function render() {
      var b = bugs[idx];
      root.innerHTML =
        '<div class="sim-controls">' +
          bugs.map(function (bg, i) {
            return '<button type="button" class="sim-btn ' + (i === idx ? 'is-active' : '') + '" data-bug="' + i + '">מקרה ' + (i + 1) + '</button>';
          }).join('') +
        '</div>' +
        '<div class="sim-pane">' +
          '<div style="font-weight:700;margin-block-end:10px;font-size:0.96rem;">דיווח מהשטח: ' + escapeHtml(b.title) + '</div>' +
          '<div class="mini-ui-item is-in-cart"><span><strong>הקומה בארכיטקטורה:</strong> ' + escapeHtml(b.layer) + '</span></div>' +
          '<p style="margin:10px 0 0;font-size:0.9rem;line-height:1.6;"><strong>ניתוח ופתרון שורש:</strong> ' + escapeHtml(b.fix) + '</p>' +
        '</div>';

      root.querySelectorAll('[data-bug]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          idx = Number(btn.getAttribute('data-bug'));
          render();
        });
      });
    }
    render();
  }

  /* ---------- Routing, Drawer & Event Delegation ---------- */
  function closeMobileDrawer() {
    var sidebar = document.getElementById('sidebarNav');
    var backdrop = document.getElementById('drawerBackdrop');
    var menuBtn = document.getElementById('mobileMenuBtn');
    if (sidebar) sidebar.classList.remove('is-open');
    if (backdrop) backdrop.hidden = true;
    if (menuBtn) menuBtn.setAttribute('aria-expanded', 'false');
  }

  function openMobileDrawer() {
    var sidebar = document.getElementById('sidebarNav');
    var backdrop = document.getElementById('drawerBackdrop');
    var menuBtn = document.getElementById('mobileMenuBtn');
    if (sidebar) sidebar.classList.add('is-open');
    if (backdrop) backdrop.hidden = false;
    if (menuBtn) menuBtn.setAttribute('aria-expanded', 'true');
  }

  function updateReadingBar() {
    var fill = document.getElementById('readingBarFill');
    if (!fill) return;
    var docEl = document.documentElement;
    var max = docEl.scrollHeight - docEl.clientHeight;
    var ratio = max > 40 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
    fill.style.transform = 'scaleX(' + ratio.toFixed(3) + ')';
  }

  function renderMain(scrollTop) {
    var main = document.getElementById('mainContent');
    if (!main) return;

    updateHeaderProgress();
    renderSidebar();

    if (searchQuery.trim()) {
      main.innerHTML = renderGlossaryOrSearch(searchQuery);
      updateReadingBar();
      return;
    }

    if (currentRoute === 'glossary') {
      main.innerHTML = renderGlossaryOrSearch('');
    } else {
      var mod = MODULES.find(function (m) { return m.id === currentRoute; });
      if (mod) {
        main.innerHTML = renderModuleView(mod);
        mountSimulator(mod.simulator.type);
      } else {
        currentRoute = 'overview';
        main.innerHTML = renderOverview();
      }
    }

    if (scrollTop) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
    updateReadingBar();
  }

  function navigateTo(route, pushHash) {
    searchQuery = '';
    var searchInput = document.getElementById('globalSearchInput');
    var clearBtn = document.getElementById('clearSearchBtn');
    if (searchInput) searchInput.value = '';
    if (clearBtn) clearBtn.hidden = true;

    currentRoute = route || 'overview';
    state.lastRoute = currentRoute;
    saveProgress();
    closeMobileDrawer();

    if (pushHash !== false) {
      history.replaceState(null, '', '#' + currentRoute);
    }
    renderMain(true);
  }

  function init() {
    applyTheme(state.theme);

    var hashRoute = (location.hash || '').replace(/^#/, '').trim();
    if (hashRoute === 'overview' || hashRoute === 'glossary' || MODULES.some(function (m) { return m.id === hashRoute; })) {
      currentRoute = hashRoute;
    } else {
      currentRoute = 'overview';
    }

    renderMain(false);

    document.addEventListener('click', function (e) {
      var navEl = e.target.closest('[data-nav]');
      if (navEl) {
        e.preventDefault();
        navigateTo(navEl.getAttribute('data-nav'));
        return;
      }

      var quizBtn = e.target.closest('[data-quiz-key]');
      if (quizBtn) {
        var qKey = quizBtn.getAttribute('data-quiz-key');
        var opt = Number(quizBtn.getAttribute('data-opt'));
        state.quizAnswers[qKey] = opt;
        saveProgress();
        var activeMod = MODULES.find(function (m) { return m.id === currentRoute; });
        var quizMount = document.getElementById('quizItemsMount');
        if (activeMod && quizMount) {
          quizMount.innerHTML = buildQuizItemsHtml(activeMod);
        } else {
          renderMain(false);
        }
        return;
      }

      if (e.target.closest('#toggleDoneBtn')) {
        var btn = e.target.closest('#toggleDoneBtn');
        var mid = btn.getAttribute('data-mod-id');
        if (state.completed[mid]) delete state.completed[mid];
        else state.completed[mid] = true;
        saveProgress();
        renderMain(false);
        return;
      }

      if (e.target.closest('#completeAndNextBtn')) {
        var cBtn = e.target.closest('#completeAndNextBtn');
        var curId = cBtn.getAttribute('data-mod-id');
        var nextId = cBtn.getAttribute('data-next-id');
        state.completed[curId] = true;
        saveProgress();
        navigateTo(nextId);
        return;
      }

      if (e.target.closest('#resetProgressBtn')) {
        state.completed = {};
        state.quizAnswers = {};
        saveProgress();
        renderMain(false);
        return;
      }
    });

    document.addEventListener('keydown', function (e) {
      if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.hasAttribute('data-nav') && e.target.tagName !== 'BUTTON' && e.target.tagName !== 'A') {
        e.preventDefault();
        navigateTo(e.target.getAttribute('data-nav'));
      }
      if (e.key === 'Escape') {
        closeMobileDrawer();
      }
    });

    var themeBtn = document.getElementById('themeToggleBtn');
    if (themeBtn) {
      themeBtn.addEventListener('click', function () {
        applyTheme(state.theme === 'dark' ? 'light' : 'dark');
      });
    }

    var mobileMenuBtn = document.getElementById('mobileMenuBtn');
    var closeDrawerBtn = document.getElementById('closeDrawerBtn');
    var backdrop = document.getElementById('drawerBackdrop');
    if (mobileMenuBtn) mobileMenuBtn.addEventListener('click', openMobileDrawer);
    if (closeDrawerBtn) closeDrawerBtn.addEventListener('click', closeMobileDrawer);
    if (backdrop) backdrop.addEventListener('click', closeMobileDrawer);

    /* Zero-latency search input (frequency gated: no animation) */
    var searchInput = document.getElementById('globalSearchInput');
    var clearBtn = document.getElementById('clearSearchBtn');
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        searchQuery = searchInput.value;
        if (clearBtn) clearBtn.hidden = !searchQuery;
        renderMain(false);
      });
    }
    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        searchQuery = '';
        if (searchInput) {
          searchInput.value = '';
          searchInput.focus();
        }
        clearBtn.hidden = true;
        renderMain(false);
      });
    }

    window.addEventListener('scroll', updateReadingBar, { passive: true });
    window.addEventListener('hashchange', function () {
      var h = (location.hash || '').replace(/^#/, '').trim();
      if (h && h !== currentRoute) navigateTo(h, false);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
