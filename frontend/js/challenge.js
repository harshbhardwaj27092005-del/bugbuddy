/**
 * BugBuddy Daily Bug Challenge, Streak & Badges Module
 * Works 100% offline with localStorage persistence and Hinglish/English support.
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'bugbuddy_challenge_v1';

  const CHALLENGES = [
    {
      id: 'ch-py-colon',
      language: 'Python',
      code: 'for i in range(5)\n    print(i)',
      options: [
        'Line 1 ke end mein ":" (colon) missing hai',
        'print(i) mein semicolon ";" chahiye',
        'range(5) galat function hai'
      ],
      correctIndex: 0,
      explain: {
        hinglish: 'Python mein for/if/def ke baad ":" lagana zaroori hota hai.',
        english: 'Python requires a trailing ":" at the end of for/if/def headers.'
      }
    },
    {
      id: 'ch-js-const',
      language: 'JavaScript',
      code: 'const count = 1;\ncount = count + 1;\nconsole.log(count);',
      options: [
        'console.log galat likha hai',
        'const variable ko dobara "=" se badal nahi sakte (use let)',
        'count + 1 string ban jayega'
      ],
      correctIndex: 1,
      explain: {
        hinglish: 'Agar value change karni ho toh "const" ki jagah "let" use karo.',
        english: 'Variables declared with "const" cannot be reassigned; use "let" instead.'
      }
    },
    {
      id: 'ch-c-scanf',
      language: 'C',
      code: 'int age;\nscanf("%d", age);\nprintf("%d", age);',
      options: [
        'scanf mein "&age" (address operator) lagana bhul gaye',
        'printf mein "&age" hona chahiye',
        'int age = 0 likhna compulsory hai'
      ],
      correctIndex: 0,
      explain: {
        hinglish: 'scanf ko variable ka memory address "&age" chahiye hota hai, warna crash ho sakta hai.',
        english: 'scanf needs the memory address "&age" to store input safely.'
      }
    },
    {
      id: 'ch-java-equals',
      language: 'Java',
      code: 'String s = new String("yes");\nif (s == "yes") {\n  System.out.println("OK");\n}',
      options: [
        'String compare karne ke liye "==" nahi, s.equals("yes") lagao',
        'System.out.println mein single quotes lagao',
        'if ke baad ":" missing hai'
      ],
      correctIndex: 0,
      explain: {
        hinglish: 'Java mein "==" memory address check karta hai; text ke liye .equals() use karo.',
        english: 'In Java, "==" checks object reference; use .equals() to compare text contents.'
      }
    },
    {
      id: 'ch-py-zero',
      language: 'Python',
      code: 'marks = [80, 90]\ntotal = 170\navg = total / (len(marks) - 2)',
      options: [
        'len(marks) error dega',
        'Denominator 0 ban raha hai -> ZeroDivisionError',
        'avg float nahi ban sakta'
      ],
      correctIndex: 1,
      explain: {
        hinglish: 'len(marks) - 2 = 0 ho gaya, aur 0 se divide karne par ZeroDivisionError aata hai.',
        english: 'Dividing by len(marks) - 2 evaluates to dividing by 0, raising ZeroDivisionError.'
      }
    },
    {
      id: 'ch-c-if-assign',
      language: 'C',
      code: 'int x = 3;\nif (x = 5) {\n  printf("Five");\n}',
      options: [
        'printf ke andar double quotes galat hain',
        'if(x = 5) assign kar raha hai, compare ke liye "==" chahiye',
        'int x = 3 allowed nahi hai'
      ],
      correctIndex: 1,
      explain: {
        hinglish: '"=" value set karta hai (jo hamesha true ho jaata hai), compare ke liye "==" lagao.',
        english: '"=" assigns 5 to x instead of comparing; use "==" inside if conditions.'
      }
    },
    {
      id: 'ch-sql-null',
      language: 'SQL',
      code: 'SELECT name FROM students\nWHERE email = NULL;',
      options: [
        'SELECT ke baad ";" nahi lagta',
        '"= NULL" ki jagah "IS NULL" use karna chahiye',
        'FROM students galat table syntax hai'
      ],
      correctIndex: 1,
      explain: {
        hinglish: 'SQL mein NULL ko "=" se compare nahi kar sakte; hamesha "IS NULL" likho.',
        english: 'In SQL, "= NULL" evaluates to unknown; use "IS NULL" instead.'
      }
    },
    {
      id: 'ch-css-flex',
      language: 'CSS',
      code: '.box {\n  justify-content: center;\n  align-items: center;\n}',
      options: [
        'justify-content spelling galat hai',
        'Parent par "display: flex;" lagana bhul gaye',
        'center ki jagah middle likhna tha'
      ],
      correctIndex: 1,
      explain: {
        hinglish: 'justify-content aur align-items tabhi kaam karte hain jab "display: flex;" laga ho.',
        english: 'Flex alignment properties only take effect when "display: flex;" is set.'
      }
    },
    {
      id: 'ch-js-loop-offbyone',
      language: 'JavaScript',
      code: 'const arr = [10, 20, 30];\nfor (let i = 0; i <= arr.length; i++) {\n  console.log(arr[i].toFixed(1));\n}',
      options: [
        'i <= arr.length se aakhri step par arr[3] undefined hoga (use i < arr.length)',
        'let i = 1 se start hona chahiye',
        'arr[i] string ban jaata hai'
      ],
      correctIndex: 0,
      explain: {
        hinglish: 'Index 0 se length - 1 tak hota hai; i <= arr.length karne par last iteration mein TypeError aata hai.',
        english: 'Using i <= arr.length reads one item past the end (undefined), causing a TypeError.'
      }
    },
    {
      id: 'ch-html-btn',
      language: 'HTML',
      code: '<form>\n  <button onclick="addCard()">Add</button>\n</form>',
      options: [
        'Button par type="button" nahi hai toh page refresh ho jayega',
        '<form> ke andar button nahi rakh sakte',
        'onclick HTML mein kaam nahi karta'
      ],
      correctIndex: 0,
      explain: {
        hinglish: 'Form ke andar button default mein submit hota hai; type="button" lagane se page reload rukta hai.',
        english: 'Buttons inside <form> default to type="submit", reloading the page unless type="button" is set.'
      }
    },
    {
      id: 'ch-live-js-loop',
      mode: 'live_js',
      language: 'JavaScript (Live Fix)',
      code: 'const nums = [10, 20, 30];\nlet sum = 0;\nfor (let i = 0; i <= nums.length; i++) {\n  sum += nums[i];\n}\nconsole.log(sum);',
      expectedOutput: '60',
      options: [],
      correctIndex: 0,
      explain: {
        hinglish: 'i <= nums.length ko i < nums.length banate hi NaN hat gaya aur exact sum 60 aaya!',
        english: 'Fixing i <= nums.length to i < nums.length avoids adding undefined and outputs 60.'
      }
    },
    {
      id: 'ch-live-js-const',
      mode: 'live_js',
      language: 'JavaScript (Live Fix)',
      code: 'const score = 5;\nscore = score + 10;\nconsole.log(score);',
      expectedOutput: '15',
      options: [],
      correctIndex: 0,
      explain: {
        hinglish: 'const ki jagah let use karne par score reassign ho gaya aur 15 print hua!',
        english: 'Changing const to let allows score reassignment and prints 15.'
      }
    },
    {
      id: 'ch-live-js-equals',
      mode: 'live_js',
      language: 'JavaScript (Live Fix)',
      code: 'const x = 3;\nif (x = 5) {\n  console.log("five");\n} else {\n  console.log("other");\n}',
      expectedOutput: 'other',
      options: [],
      correctIndex: 0,
      explain: {
        hinglish: 'if (x === 5) use karne se assignment bug fix ho gaya aur x=3 ke liye "other" print hua!',
        english: 'Replacing = with === checks equality cleanly and logs "other" for x = 3.'
      }
    }
  ];

  const BADGES = [
    { id: 'first-fix', label: 'First Bug', check: (s) => s.solvedIds.length >= 1 },
    { id: 'three-day', label: '3-Day Streak', check: (s) => s.streak >= 3 },
    { id: 'polyglot', label: '3+ Languages', check: (s) => s.languagesSolved.length >= 3 },
    { id: 'five-solved', label: '5 Bugs Fixed', check: (s) => s.solvedIds.length >= 5 },
    { id: 'seven-day', label: '7-Day Streak', check: (s) => s.streak >= 7 },
    { id: 'all-star', label: 'Bug Master', check: (s) => s.solvedIds.length >= 10 }
  ];

  function getLocalDateKey(dateObj) {
    const d = dateObj || new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function getYesterdayKey(dateObj) {
    const d = dateObj ? new Date(dateObj.getTime()) : new Date();
    d.setDate(d.getDate() - 1);
    return getLocalDateKey(d);
  }

  function getDailyChallengeIndex(dateKey) {
    let hash = 0;
    for (let i = 0; i < dateKey.length; i++) {
      hash = (hash * 31 + dateKey.charCodeAt(i)) % 100000;
    }
    return hash % CHALLENGES.length;
  }

  function loadProgress() {
    const defaults = {
      streak: 0,
      lastSolvedDate: '',
      solvedIds: [],
      languagesSolved: []
    };
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      return {
        streak: Number(parsed.streak) || 0,
        lastSolvedDate: typeof parsed.lastSolvedDate === 'string' ? parsed.lastSolvedDate : '',
        solvedIds: Array.isArray(parsed.solvedIds) ? parsed.solvedIds : [],
        languagesSolved: Array.isArray(parsed.languagesSolved) ? parsed.languagesSolved : []
      };
    } catch (_err) {
      return defaults;
    }
  }

  function saveProgress(prog) {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(prog));
    } catch (_err) {
      // Ignore storage errors cleanly.
    }
  }

  function applySolveToProgress(prog, challenge, nowDate) {
    const todayKey = getLocalDateKey(nowDate);
    const yesterdayKey = getYesterdayKey(nowDate);
    const next = {
      streak: prog.streak,
      lastSolvedDate: prog.lastSolvedDate,
      solvedIds: prog.solvedIds.slice(),
      languagesSolved: prog.languagesSolved.slice()
    };

    if (next.lastSolvedDate !== todayKey) {
      if (next.lastSolvedDate === yesterdayKey) {
        next.streak += 1;
      } else {
        next.streak = 1;
      }
      next.lastSolvedDate = todayKey;
    } else if (next.streak === 0) {
      next.streak = 1;
    }

    if (!next.solvedIds.includes(challenge.id)) {
      next.solvedIds.push(challenge.id);
    }
    if (!next.languagesSolved.includes(challenge.language)) {
      next.languagesSolved.push(challenge.language);
    }
    return next;
  }

  function getEarnedBadges(prog) {
    return BADGES.map((b) => ({
      id: b.id,
      label: b.label,
      unlocked: b.check(prog)
    }));
  }

  function runLiveJsChallenge(userCode) {
    const guard = (global.BugBuddy.runner && typeof global.BugBuddy.runner.guardSyncLoops === 'function')
      ? global.BugBuddy.runner.guardSyncLoops
      : (c) => c;
    const guarded = guard(userCode);
    const outputs = [];
    const mockConsole = {
      log: (...args) => outputs.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '))
    };
    try {
      const fn = new Function('console', 'window', 'document', 'fetch', 'globalThis', `"use strict";\n${guarded}`);
      fn(mockConsole, undefined, undefined, undefined, undefined);
      return { ok: true, output: outputs.join('\n').trim() };
    } catch (err) {
      return { ok: false, error: (err && err.message) ? err.message : String(err) };
    }
  }

  function init() {
    const { state } = global.BugBuddy;

    const modal = document.getElementById('challenge-modal');
    const backdrop = document.getElementById('challenge-modal-backdrop');
    const closeBtn = document.getElementById('challenge-close-btn');
    const triggerBtn = document.getElementById('practice-bug-btn');
    const homeStreakPill = document.getElementById('home-streak-pill');
    const streakPill = document.getElementById('challenge-streak-pill');
    const solvedCountEl = document.getElementById('challenge-solved-count');
    const langTagEl = document.getElementById('challenge-lang-tag');
    const codeEl = document.getElementById('challenge-code');
    const liveWrapEl = document.getElementById('challenge-live-wrap');
    const liveEditorEl = document.getElementById('challenge-editor');
    const liveVerifyBtn = document.getElementById('challenge-verify-btn');
    const liveOutEl = document.getElementById('challenge-live-out');
    const optionsEl = document.getElementById('challenge-options');
    const feedbackEl = document.getElementById('challenge-feedback');
    const badgesEl = document.getElementById('challenge-badges-list');
    const nextBtn = document.getElementById('challenge-next-btn');

    if (!codeEl || !optionsEl || !badgesEl) return null;

    let progress = loadProgress();
    let currentIdx = getDailyChallengeIndex(getLocalDateKey());
    let selectedOption = null;

    function openModal() {
      if (!modal) return;
      modal.hidden = false;
      if (closeBtn) closeBtn.focus();
    }

    function closeModal() {
      if (!modal || modal.hidden) return;
      modal.hidden = true;
      if (triggerBtn) triggerBtn.focus();
    }

    function getTone() {
      return state && state.get('tone') === 'english' ? 'english' : 'hinglish';
    }

    function renderStatsAndBadges() {
      const streakLabel = `${progress.streak}d streak`;
      if (homeStreakPill) {
        homeStreakPill.textContent = streakLabel;
      }
      if (streakPill) {
        streakPill.textContent = streakLabel;
      }
      if (solvedCountEl) {
        solvedCountEl.textContent = `${progress.solvedIds.length} solved`;
      }
      badgesEl.textContent = '';
      getEarnedBadges(progress).forEach((badge) => {
        const chip = document.createElement('span');
        chip.className = `badge-pill ${badge.unlocked ? 'badge-pill--unlocked' : 'badge-pill--locked'}`;
        chip.textContent = badge.unlocked ? `★ ${badge.label}` : badge.label;
        badgesEl.appendChild(chip);
      });
    }

    function renderChallenge() {
      const ch = CHALLENGES[currentIdx];
      const tone = getTone();
      selectedOption = null;

      if (langTagEl) langTagEl.textContent = ch.language;
      codeEl.textContent = ch.code;
      if (feedbackEl) {
        feedbackEl.hidden = true;
        feedbackEl.textContent = '';
      }

      const isLive = ch.mode === 'live_js';
      if (liveWrapEl) liveWrapEl.hidden = !isLive;
      if (liveOutEl) {
        liveOutEl.hidden = true;
        liveOutEl.textContent = '';
      }
      if (isLive && liveEditorEl) {
        liveEditorEl.value = ch.code;
      }
      codeEl.hidden = isLive;

      optionsEl.textContent = '';
      optionsEl.hidden = isLive;

      (isLive ? [] : ch.options).forEach((optText, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'challenge-opt-btn';
        btn.textContent = optText;
        btn.addEventListener('click', () => {
          selectedOption = idx;
          const allBtns = optionsEl.querySelectorAll('.challenge-opt-btn');
          allBtns.forEach((other, otherIdx) => {
            other.classList.remove('challenge-opt--wrong', 'challenge-opt--correct');
            if (otherIdx === idx) {
              other.classList.add(idx === ch.correctIndex ? 'challenge-opt--correct' : 'challenge-opt--wrong');
            }
          });

          if (!feedbackEl) return;
          feedbackEl.hidden = false;

          if (idx === ch.correctIndex) {
            progress = applySolveToProgress(progress, ch, new Date());
            saveProgress(progress);
            renderStatsAndBadges();
            feedbackEl.className = 'feedback-banner feedback-banner--success';
            const prefix = tone === 'english' ? 'Correct!' : 'Sahi pakde!';
            feedbackEl.textContent = `${prefix} ${ch.explain[tone]}`;
          } else {
            feedbackEl.className = 'feedback-banner feedback-banner--error';
            feedbackEl.textContent =
              tone === 'english'
                ? 'Not quite — read the snippet carefully and try another option.'
                : 'Yeh nahi hai — code dhyan se dekho aur doosra option try karo.';
          }
        });
        optionsEl.appendChild(btn);
      });

      renderStatsAndBadges();
    }

    if (liveVerifyBtn && liveEditorEl) {
      liveVerifyBtn.addEventListener('click', () => {
        const ch = CHALLENGES[currentIdx];
        if (!ch || ch.mode !== 'live_js') return;
        const tone = getTone();
        const res = runLiveJsChallenge(liveEditorEl.value);
        if (liveOutEl) {
          liveOutEl.hidden = false;
          liveOutEl.textContent = res.ok ? `Output: ${res.output || '(empty)'}` : `Error: ${res.error}`;
        }
        if (!feedbackEl) return;
        feedbackEl.hidden = false;
        if (res.ok && res.output === ch.expectedOutput) {
          progress = applySolveToProgress(progress, ch, new Date());
          saveProgress(progress);
          renderStatsAndBadges();
          feedbackEl.className = 'feedback-banner feedback-banner--success';
          const expl = ch.explain[tone] || ch.explain.hinglish;
          feedbackEl.textContent = `${tone === 'english' ? 'Verified!' : 'Sahi fix!'} ${expl}`;
        } else {
          feedbackEl.className = 'feedback-banner feedback-banner--error';
          feedbackEl.textContent = res.ok
            ? `Expected "${ch.expectedOutput}", got "${res.output || '(nothing)'}". Fix the bug & run again!`
            : `Runtime Error: ${res.error}`;
        }
      });
    }

    if (nextBtn) {
      nextBtn.addEventListener('click', () => {
        currentIdx = (currentIdx + 1) % CHALLENGES.length;
        renderChallenge();
      });
    }

    if (triggerBtn) {
      triggerBtn.addEventListener('click', openModal);
    }
    if (closeBtn) {
      closeBtn.addEventListener('click', closeModal);
    }
    if (backdrop) {
      backdrop.addEventListener('click', closeModal);
    }
    global.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        closeModal();
      }
    });

    renderChallenge();

    return {
      open: openModal,
      close: closeModal,
      refresh() {
        const ch = CHALLENGES[currentIdx];
        const tone = getTone();
        renderStatsAndBadges();
        if (feedbackEl && !feedbackEl.hidden && selectedOption !== null) {
          if (selectedOption === ch.correctIndex) {
            const prefix = tone === 'english' ? 'Correct!' : 'Sahi pakde!';
            feedbackEl.textContent = `${prefix} ${ch.explain[tone]}`;
          } else {
            feedbackEl.textContent =
              tone === 'english'
                ? 'Not quite — read the snippet carefully and try another option.'
                : 'Yeh nahi hai — code dhyan se dekho aur doosra option try karo.';
          }
        }
      }
    };
  }

  let controller = null;

  global.BugBuddy = global.BugBuddy || {};
  global.BugBuddy.challenge = {
    init() {
      controller = init();
      return controller;
    },
    refresh() {
      if (controller) controller.refresh();
    },
    CHALLENGES,
    BADGES,
    applySolveToProgress,
    getEarnedBadges,
    getDailyChallengeIndex,
    getLocalDateKey,
    runLiveJsChallenge
  };
})(window);
