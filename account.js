/*
 * FILE NOTE
 * What: logic for account.html (forgot password, reset, email check, unsubscribe). Public actions:
 * passwordresetrequest, passwordreset, emailconfirm, unsubscribe. Shows server messages with textContent only.
 */
(function () {
  const statusBox = document.getElementById('status');

  function say(text, isError) {
    statusBox.textContent = text;
    statusBox.className = 'status' + (isError ? ' is-error' : '');
  }

  async function api(action, data) {
    const response = await fetch('/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ action: action }, data))
    });
    let result = null;
    try { result = await response.json(); } catch (error) { /* below */ }
    if (!response.ok || !result || result.success !== true) {
      throw new Error(result && result.error ? result.error : 'The postal service did not answer. Please try again.');
    }
    return result;
  }

  function showView(name) {
    document.querySelectorAll('section[id^="view-"]').forEach(function (section) {
      section.hidden = section.id !== 'view-' + name;
    });
  }

  async function busy(button, task) {
    button.disabled = true;
    try { await task(); } catch (error) { say(error.message, true); } finally { button.disabled = false; }
  }

  const hash = window.location.hash.replace(/^#/, '');
  const match = /^(reset|verify|unsubscribe)=([0-9a-f]+)$/.exec(hash);
  // Remove the token from the address bar so it is not kept in history or shared by accident.
  if (match && window.history.replaceState) window.history.replaceState(null, '', window.location.pathname);

  if (hash === 'forgot' || hash === '') {
    showView('forgot');
    const form = document.getElementById('forgot-form');
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      busy(form.querySelector('button'), async function () {
        const result = await api('passwordresetrequest', { identifier: form.identifier.value });
        say(result.message, false);
      });
    });
  } else if (match && match[1] === 'reset') {
    showView('reset');
    const form = document.getElementById('reset-form');
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      if (form.password.value !== form.again.value) { say('The two passwords are not the same.', true); return; }
      busy(form.querySelector('button'), async function () {
        const result = await api('passwordreset', { token: match[2], password: form.password.value });
        form.hidden = true;
        say(result.message, false);
      });
    });
  } else if (match && match[1] === 'verify') {
    showView('verify');
    api('emailconfirm', { token: match[2] })
      .then(function (result) { document.querySelector('#view-verify h1').textContent = 'Email confirmed'; say(result.message, false); })
      .catch(function (error) { document.querySelector('#view-verify h1').textContent = 'Email not confirmed'; say(error.message, true); });
  } else if (match && match[1] === 'unsubscribe') {
    showView('unsubscribe');
    const button = document.getElementById('unsubscribe-button');
    button.addEventListener('click', function () {
      busy(button, async function () {
        const result = await api('unsubscribe', { token: match[2] });
        button.hidden = true;
        say(result.message, false);
      });
    });
  } else {
    showView('unknown');
  }
})();
