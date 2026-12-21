/*
 * FILE NOTE
 * What: Correspondent Portal (the reader's own account): edit details, email check, change password, download my data,
 * delete my account. Member actions: sessionvalidate, profileupdate, emailcheckresend, passwordchange, accountexport, accountdelete.
 * Careful: after "delete", the saved session (localStorage NAREHATE_SESSION) is removed and the whole site reloads.
 */
(function () {
  const R = window.NarehateRoom;

  async function currentUser() {
    const result = await R.api('sessionvalidate');
    if (!result.authenticated) { const e = new Error('Please sign in again.'); e.status = 401; throw e; }
    return result.user;
  }

  function field(label, name, value, type, extra) {
    return R.el('label', { class: 'teller-field' }, [
      R.el('span', { text: label }),
      R.el('input', Object.assign({ name: name, value: value || '', type: type || 'text' }, extra || {}))
    ]);
  }

  function formMessage() {
    return R.el('p', { class: 'teller-panel-note', hidden: 'hidden', role: 'status' });
  }

  function say(node, text, isError) {
    node.textContent = text;
    node.className = isError ? 'teller-panel-error' : 'teller-panel-note';
    node.hidden = false;
  }

  /* ---------- My details ---------- */
  async function showProfile() {
    R.open('My Details');
    if (!R.sessionToken()) { R.show([R.signedOutNote()]); return; }
    try {
      renderProfile(await currentUser());
    } catch (error) { R.showError(error); }
  }

  function renderProfile(user) {
    const message = formMessage();
    const emailState = user.EMAIL
      ? R.el('p', { class: 'teller-panel-note' }, [
          user.EMAIL_VERIFIED ? 'Your email is confirmed.' : 'Your email is not confirmed yet. ',
          user.EMAIL_VERIFIED ? null : R.el('button', { type: 'button', class: 'teller-panel-button is-quiet', text: 'Send the confirmation email', onclick: async function () {
            try {
              const r = await R.api('emailcheckresend');
              say(message, r.sent ? 'Sent. Open the link in the email within three days.' : r.emailOff ? 'The office cannot send emails yet. Please try again later.' : 'Nothing to send.', false);
            } catch (error) { say(message, error.message, true); }
          } })
        ])
      : null;
    const form = R.el('form', { class: 'teller-form' }, [
      R.el('p', { class: 'teller-list-meta', text: user.CORRESPONDENT_ID + ' · @' + user.USERNAME }),
      field('Name', 'name', user.NAME, 'text', { required: 'required', maxlength: '100', autocomplete: 'name' }),
      field('Email', 'email', user.EMAIL, 'email', { maxlength: '150', autocomplete: 'email' }),
      field('Phone', 'phone', user.PHONE, 'tel', { maxlength: '30', autocomplete: 'tel' }),
      field('Occupation', 'occupation', user.OCCUPATION, 'text', { maxlength: '150' }),
      field('Hobbies', 'hobbies', user.HOBBIES, 'text', { maxlength: '300' }),
      message,
      R.el('button', { type: 'submit', class: 'teller-panel-button', text: 'Save my details' })
    ]);
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(form).entries());
      try {
        const result = await R.api('profileupdate', { profile: data });
        renderProfile(result.user);
        const note = document.querySelector('#room-panel-body .teller-panel-note[role="status"]');
        if (note) say(note, result.emailCheck && result.emailCheck.sent ? 'Saved. We sent a confirmation link to your new email.' : 'Saved.', false);
      } catch (error) { say(message, error.message, true); }
    });
    R.show([emailState, form]);
  }

  /* ---------- Password ---------- */
  async function showPassword() {
    R.open('Password');
    if (!R.sessionToken()) { R.show([R.signedOutNote()]); return; }
    let user;
    try { user = await currentUser(); } catch (error) { R.showError(error); return; }
    const message = formMessage();
    const form = R.el('form', { class: 'teller-form' }, [
      user.HAS_PASSWORD
        ? field('Current password', 'currentPassword', '', 'password', { required: 'required', autocomplete: 'current-password' })
        : R.el('p', { class: 'teller-panel-note', text: 'You sign in with Google. You can also set a password here.' }),
      field('New password (8+ characters)', 'newPassword', '', 'password', { required: 'required', minlength: '8', autocomplete: 'new-password' }),
      message,
      R.el('button', { type: 'submit', class: 'teller-panel-button', text: 'Change password' })
    ]);
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(form).entries());
      try {
        const result = await R.api('passwordchange', data);
        form.reset();
        say(message, result.message, false);
      } catch (error) { say(message, error.message, true); }
    });
    R.show([form]);
  }

  /* ---------- My data ---------- */
  function showPrivacy() {
    R.open('My Data');
    if (!R.sessionToken()) { R.show([R.signedOutNote()]); return; }
    const message = formMessage();
    const download = R.el('button', { type: 'button', class: 'teller-panel-button', text: 'Download a copy of my data', onclick: async function () {
      try {
        const result = await R.api('accountexport');
        const blob = new Blob([JSON.stringify(result.data, null, 2)], { type: 'application/json' });
        const link = R.el('a', { href: URL.createObjectURL(blob), download: 'narehate-my-data.json' });
        document.body.appendChild(link);
        link.click();
        link.remove();
        say(message, 'Downloaded: narehate-my-data.json', false);
      } catch (error) { say(message, error.message, true); }
    } });

    const deleteForm = R.el('form', { class: 'teller-form room-danger' }, [
      R.el('h4', { class: 'teller-letter-title', text: 'Delete my account' }),
      R.el('p', { class: 'teller-panel-note', text: 'This cancels your subscription and wipes your name, email, phone, address and letters. It cannot be undone. Paid months are not refunded here; ask the office first if you need that.' }),
      field('Your password (leave empty if you only use Google)', 'password', '', 'password', { autocomplete: 'current-password' }),
      field('Type DELETE to confirm', 'confirm', '', 'text', { required: 'required', autocomplete: 'off' }),
      R.el('button', { type: 'submit', class: 'teller-panel-button is-quiet', text: 'Delete my account' })
    ]);
    deleteForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(deleteForm).entries());
      try {
        const result = await R.api('accountdelete', data);
        localStorage.removeItem('NAREHATE_SESSION');
        R.show([R.el('p', { class: 'teller-panel-note', text: result.message })]);
        setTimeout(function () { (window.top || window).location.href = '/'; }, 2500);
      } catch (error) { say(message, error.message, true); }
    });

    R.show([
      R.el('p', { class: 'teller-panel-note' }, [
        'How the office uses your data is explained in the ',
        R.el('a', { class: 'room-link', href: '/privacy.html', target: '_blank', rel: 'noopener', text: 'privacy notice' }),
        '.'
      ]),
      download, message, deleteForm
    ]);
  }

  R.services.profile = showProfile;
  R.services.password = showPassword;
  R.services.privacy = showPrivacy;
})();
