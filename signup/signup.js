/* Kencha House sign-up form.
   Sends the form to the Google Apps Script web app in signup-config.js,
   which saves it to the Sheet and emails the parent. */
(function () {
  var form = document.getElementById('su-form');
  if (!form) return;
  var endpoint = (window.KH_SIGNUP_ENDPOINT || '').trim();
  var errorBox = document.getElementById('su-error');
  var submit = form.querySelector('.su-submit');
  var classId = form.elements.classId.value;
  var loadedAt = Date.now();

  var today = new Date();
  document.getElementById('signedOn').value = today.toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' });

  function showError(msg) {
    errorBox.textContent = msg;
    errorBox.hidden = false;
    errorBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function markFull(slots) {
    Object.keys(slots || {}).forEach(function (id) {
      var input = form.querySelector('input[name="slot"][value="' + id + '"]');
      var label = form.querySelector('[data-status="' + id + '"]');
      if (!input || !label || input.hasAttribute('data-force-full')) return;
      var full = !!(slots[id] && slots[id].full);
      input.disabled = full;
      if (full) input.checked = false;
      label.textContent = full ? 'Full' : 'Spots open';
    });
  }

  if (!endpoint) {
    errorBox.className = 'su-msg su-msg--info';
    errorBox.textContent = 'Online sign-up opens soon. For now, please email kenchahouse@gmail.com to save a spot.';
    errorBox.hidden = false;
    submit.disabled = true;
    return;
  }

  // Show which time slots are already full.
  fetch(endpoint + '?class=' + encodeURIComponent(classId))
    .then(function (r) { return r.json(); })
    .then(function (data) { if (data && data.slots) markFull(data.slots); })
    .catch(function () { /* the server still checks on submit */ });

  var copyBtn = document.getElementById('copy-email');
  if (copyBtn) copyBtn.addEventListener('click', function () {
    var done = function () { copyBtn.textContent = 'Copied! Now open your bank app'; };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText('kenchahouse@gmail.com').then(done, function () { copyBtn.textContent = 'kenchahouse@gmail.com'; });
    } else { copyBtn.textContent = 'kenchahouse@gmail.com'; }
  });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    errorBox.hidden = true;

    if (!form.checkValidity()) {
      var bad = form.querySelector(':invalid');
      var name = bad && bad.closest('fieldset') ? bad.closest('fieldset').querySelector('legend').textContent.replace(/^\d\s·\s/, '') : '';
      showError('Please fill in everything marked as needed' + (name ? ' in "' + name + '"' : '') + ', then try again.');
      if (bad) bad.focus();
      return;
    }

    var data = {};
    new FormData(form).forEach(function (v, k) { data[k] = typeof v === 'string' ? v.trim() : v; });
    data.elapsedMs = Date.now() - loadedAt;
    var slotInput = form.querySelector('input[name="slot"]:checked');
    var slotLabel = slotInput ? slotInput.parentNode.querySelector('b').textContent : '';

    submit.disabled = true;
    submit.textContent = 'Signing you up…';

    // text/plain keeps this a "simple" request, which Apps Script accepts without a CORS preflight.
    fetch(endpoint, { method: 'POST', body: JSON.stringify(data) })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (res && res.ok) {
          var due = new Date(Date.now() + 24 * 3600 * 1000);
          var dueText = due.toLocaleString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
          var childFull = data.childName + ' ' + (data.childLastName || '');
          var fills = { child: data.childName, slot: slotLabel, due: dueText, message: childFull.trim() + ', ' + slotLabel };
          Object.keys(fills).forEach(function (k) {
            document.querySelectorAll('[data-fill="' + k + '"]').forEach(function (el) { el.textContent = fills[k]; });
          });
          // Analytics: count the sign-up. Class and time slot only, never names or contact details.
          if (window.khTrack) window.khTrack('sign_up', { method: 'class_form', class_id: data.classId || '', class_slot: data.slot || '' });
          document.getElementById('signup').hidden = true;
          var done = document.getElementById('done');
          done.hidden = false;
          window.scrollTo({ top: 0, behavior: 'smooth' });
          return;
        }
        if (res && res.slots) markFull(res.slots);
        showError((res && res.message) || 'Something went wrong. Please try again, or email kenchahouse@gmail.com.');
      })
      .catch(function () {
        showError('We could not reach the sign-up system. Please try again in a minute, or email kenchahouse@gmail.com.');
      })
      .then(function () {
        submit.disabled = false;
        submit.textContent = 'Sign up and get payment details';
      });
  });
})();
