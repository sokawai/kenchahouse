/* Kencha House teacher pages.
   Signs a teacher in with an emailed code, then shows the class plan that the
   Google Apps Script sends back. Nothing private is stored in this file. */
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var endpoint = (window.KH_TEACHERS_ENDPOINT || '').trim();
  var KEY = 'kh-teacher-token', SLOT = 'kh-teacher-slot';
  var plan = null, email = '';

  // Private browsing can block storage. Then the sign-in lasts until the page closes.
  var memory = {};
  function load(k) { try { return localStorage.getItem(k); } catch (e) { return memory[k] || null; } }
  function save(k, v) { memory[k] = v; try { localStorage.setItem(k, v); } catch (e) { /* kept in memory */ } }
  function drop(k) { delete memory[k]; try { localStorage.removeItem(k); } catch (e) { /* nothing saved */ } }

  function call(data) {
    return fetch(endpoint, { method: 'POST', body: JSON.stringify(data) }).then(function (r) { return r.json(); });
  }
  function error(msg) { $('error').textContent = msg || ''; }
  function status(msg) { $('status').textContent = msg || ''; }
  var OFFLINE = 'We couldn’t connect. Check your internet and try again.';

  // ---------- Sign-in ----------
  function show(step) {
    $('app').hidden = true;
    $('signin').hidden = false;
    $('closed').hidden = step !== 'closed';
    $('email-form').hidden = step !== 'email';
    $('code-form').hidden = step !== 'code';
    if (step === 'email') $('email').focus();
    if (step === 'code') { $('code').value = ''; $('code').focus(); }
  }

  function busy(form, on) {
    form.querySelectorAll('button').forEach(function (b) { b.disabled = on; });
  }

  function sendCode(form) {
    error(''); status('Sending your code…'); busy(form, true);
    return call({ action: 'code', email: email }).then(function (res) {
      status('');
      if (!res.ok) { error(res.message); return false; }
      return true;
    }).catch(function () { status(''); error(OFFLINE); return false; })
      .then(function (ok) { busy(form, false); return ok; });
  }

  $('email-form').addEventListener('submit', function (e) {
    e.preventDefault();
    email = $('email').value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { error('Please check your email address.'); $('email').focus(); return; }
    sendCode(this).then(function (ok) {
      if (!ok) return;
      $('sent-to').textContent = email;
      show('code');
    });
  });

  $('code-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var form = this, code = $('code').value.replace(/\D/g, '');
    if (code.length !== 6) { error('Please type all 6 digits.'); $('code').focus(); return; }
    error(''); status('Signing you in…'); busy(form, true);
    call({ action: 'verify', email: email, code: code }).then(function (res) {
      busy(form, false); status('');
      if (!res.ok) { error(res.message); $('code').select(); return; }
      save(KEY, res.token);
      open();
    }).catch(function () { busy(form, false); status(''); error(OFFLINE); });
  });

  $('resend').addEventListener('click', function () {
    sendCode($('code-form')).then(function (ok) { if (ok) status('We asked for a new code. If it doesn’t come, wait a minute and try again.'); });
  });
  $('other').addEventListener('click', function () { error(''); status(''); show('email'); });

  $('signout').addEventListener('click', function () {
    call({ action: 'signout', token: load(KEY) }).catch(function () { /* signed out on this phone anyway */ });
    drop(KEY); plan = null; $('view').textContent = ''; $('pills').textContent = '';
    error(''); status('You’re signed out.'); show('email');
  });

  /** Gets the class plan with this phone's saved sign-in. */
  function open() {
    show(''); error(''); status('Opening your class plan…');
    call({ action: 'content', token: load(KEY) }).then(function (res) {
      status('');
      if (res.ok) { plan = res.content; start(); return; }
      if (res.reason === 'signin') { drop(KEY); show('email'); }
      error(res.message);
      if (res.reason !== 'signin') retry();
    }).catch(function () { status(''); error(OFFLINE); retry(); });
  }
  function retry() {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'kh-btn kh-btn--primary'; b.textContent = 'Try again';
    b.addEventListener('click', open);
    $('status').appendChild(b);
  }

  // ---------- Class plan ----------
  function start() {
    $('signin').hidden = true;
    $('app').hidden = false;
    $('pills').innerHTML = plan.weeks.map(function (w) { return '<a href="#week-' + w.n + '"><b>Week ' + w.n + '</b>' + w.mon + ' ' + w.day + '</a>'; }).join('');
    route(true);
  }

  /** The next class from today, or the last one once they are all done. */
  function nextWeek() {
    var d = new Date(), today = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    return plan.weeks.filter(function (w) { return w.iso >= today; })[0] || plan.weeks[plan.weeks.length - 1];
  }

  function weeksHtml() {
    var next = nextWeek().n;
    return '<h1 tabindex="-1">' + plan.title + '</h1><ul class="weeks">' + plan.weeks.map(function (w) {
      return '<li><a href="#week-' + w.n + '"' + (w.n === next ? ' class="next"' : '') + '><span class="date"><small>' + w.mon + '</small>' + w.day +
        '</span><span class="name"><small>Week ' + w.n + (w.n === next ? ' · Next class' : '') + '</small><b>' + w.title + '</b><span class="kh-hangul" lang="ko">' + w.ko +
        '</span></span><span class="art" style="background:var(--kh-' + w.tint + ')">' + w.art + '</span></a></li>';
    }).join('') + '</ul>';
  }

  /** 9:15 becomes 9:15 AM. Classes run from morning to just after noon. */
  function ampm(text) {
    return text.replace(/(^|[^\d:])(8|9|10|11|12):(\d\d)(?!\d| ?[AP]M)/g, function (all, before, h, m) {
      return before + h + ':' + m + (h === '12' ? '\u00a0PM' : '\u00a0AM');
    });
  }
  function labelTimes(view) {
    var walk = document.createTreeWalker(view, NodeFilter.SHOW_TEXT), n;
    while ((n = walk.nextNode())) if (/\d:\d\d/.test(n.data)) n.data = ampm(n.data);
  }

  /** Puts the week's colours and words in one box, so it's clear what to teach. */
  function mainWords(view) {
    var words = view.querySelector('.words'), colours = view.querySelector('.cols');
    if (!words) return;
    var box = document.createElement('section');
    box.className = 'teach';
    box.setAttribute('aria-labelledby', 'teach-title');
    box.innerHTML = '<h2 id="teach-title">Main words to teach</h2><p>Say, repeat and practise these all class.</p>';
    words.before(box);
    if (colours) box.append(colours);
    box.append(words);
  }

  function setSlot(slot) {
    save(SLOT, slot);
    document.querySelectorAll('[data-slot]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.slot === slot)); });
    document.querySelectorAll('time[data-a]').forEach(function (t) { t.textContent = ampm(t.dataset[slot]).replace('\u00a0', ' '); });
  }

  function route(first) {
    if (!plan) return;
    var h = location.hash.slice(1), m = /^week-(\d+)$/.exec(h);
    var week = m && plan.weeks.filter(function (w) { return w.n === Number(m[1]); })[0];
    var view = $('view');
    view.innerHTML = week ? week.html : h === 'toys' ? plan.toys : h === 'rules' ? plan.rules : weeksHtml();
    view.querySelectorAll('img[data-photo]').forEach(function (img) { img.src = plan.photos[img.dataset.photo] || ''; });

    var tab = h === 'toys' || h === 'rules' ? h : 'weeks';
    document.querySelectorAll('[data-tab]').forEach(function (a) {
      if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    $('pills').hidden = !week;
    if (week) {
      mainWords(view);
      labelTimes(view);
      setSlot(load(SLOT) === 'b' ? 'b' : 'a');
      $('pills').querySelectorAll('a').forEach(function (a, i) {
        var on = plan.weeks[i].n === week.n;
        if (on) { a.setAttribute('aria-current', 'page'); $('pills').scrollLeft = a.offsetLeft - 20; } else a.removeAttribute('aria-current');
      });
    }
    window.scrollTo(0, 0);
    var title = view.querySelector('h1');
    if (!first && title) title.focus({ preventScroll: true });
  }

  $('view').addEventListener('click', function (e) {
    var b = e.target.closest('[data-slot]');
    if (b) setSlot(b.dataset.slot);
  });
  window.addEventListener('hashchange', function () { route(false); });

  if (!endpoint) show('closed');
  else if (load(KEY)) open();
  else show('email');
})();
