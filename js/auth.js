(() => {
  const API = window.BDF_API_URL || 'http://localhost:3000';
  const $ = (id) => document.getElementById(id);
  const message = (text, error = false) => {
    const el = $('form-message');
    if (!el) return;
    el.textContent = text;
    el.className = `form-message ${error ? 'is-error' : 'is-success'}`;
  };

  async function api(path, options = {}) {
    const isFormData = options.body instanceof FormData;
    const headers = {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...(options.headers || {})
    };
    const response = await fetch(`${API}/api/auth${path}`, {
      ...options,
      credentials: 'include',
      headers
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(
        data.error || 'The request could not be completed.'
      );
      error.data = data;
      throw error;
    }
    return data;
  }

  const goToDashboard = (user) => { location.href = user.role === 'admin' ? 'admin.html' : 'dashboard.html'; };
  document.querySelectorAll('[data-password-toggle]').forEach((button) => {
    button.addEventListener('click', () => {
      const input = $(button.dataset.passwordToggle);
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';

      const label = button.querySelector('.password-toggle-label');
      if (label) {
        label.textContent = show ? 'Hide' : 'Show';
      } else {
        button.textContent = show ? 'Hide' : 'Show';
      }

      const currentIcon = button.querySelector('.lucide, [data-lucide]');
      if (currentIcon) {
        const nextIcon = document.createElement('i');
        nextIcon.setAttribute('data-lucide', show ? 'eye-off' : 'eye');
        nextIcon.className = 'icon icon-sm';
        nextIcon.setAttribute('aria-hidden', 'true');
        currentIcon.replaceWith(nextIcon);
        window.BDFMotion?.refreshLucideIcons?.(button);
      }

      button.setAttribute('aria-pressed', String(show));
      button.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });
  });
  const forgotForm = $('forgot-password-form');
  if (forgotForm) forgotForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = forgotForm.querySelector('[type="submit"]'); submit.disabled = true;
    try {
      const fields = Object.fromEntries(new FormData(forgotForm).entries());
      const data = await api('/forgot-password', { method: 'POST', body: JSON.stringify(fields) });
      message(data.message || 'If an active account exists, a reset link will be sent.');
      forgotForm.reset();
    } catch (error) { message(error.message, true); }
    finally { submit.disabled = false; }
  });
  const resetForm = $('reset-password-form');
  if (resetForm) resetForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = resetForm.querySelector('[type="submit"]'); submit.disabled = true;
    try {
      const fields = Object.fromEntries(new FormData(resetForm).entries());
      fields.token = new URLSearchParams(location.search).get('token') || '';
      if (fields.password !== fields.confirmPassword) throw new Error('Passwords do not match.');
      const data = await api('/reset-password', { method: 'POST', body: JSON.stringify({ token: fields.token, password: fields.password }) });
      message(data.message || 'Password updated. You can sign in now.');
      resetForm.reset();
      const link = $('back-to-login');
      if (link) {
        link.hidden = false;
        window.BDFMotion?.animateReveal?.(link);
      }
    } catch (error) { message(error.message, true); }
    finally { submit.disabled = false; }
  });
  const form = $('auth-form');
  let pendingVerificationEmail = '';

  const verificationPanel = $('email-verification-panel');
  const verificationForm = $('email-verification-form');
  const verificationMessage = $('verification-message');

  function showVerificationPanel(email) {
    pendingVerificationEmail = email;

    if ($('verification-email')) {
      $('verification-email').textContent = email;
    }

    if (form) form.hidden = true;
    if (verificationPanel) {
      verificationPanel.hidden = false;
      window.BDFMotion?.animateReveal?.(verificationPanel);
      window.BDFMotion?.refreshLucideIcons?.(verificationPanel);
    }

    if (verificationMessage) {
      verificationMessage.textContent =
        'Enter the 6-digit code sent to your email.';
      verificationMessage.className = 'form-message';
    }

    $('verification-otp')?.focus();
  }

  // Registration and login
  if (form) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();

      const submit = form.querySelector('[type="submit"]');
      submit.disabled = true;

      try {
        const fields = Object.fromEntries(new FormData(form).entries());
        const mode = form.dataset.mode;

        const endpoint =
          mode === 'register' ? '/register' :
            mode === 'admin' ? '/admin/login' : '/login';

        const data = await api(endpoint, {
          method: 'POST',
          body: JSON.stringify(fields)
        });

        if (data.verificationRequired) {
          showVerificationPanel(data.email || fields.email);
          return;
        }

        goToDashboard(data.user);

      } catch (error) {
        if (error.data?.verificationRequired) {
          showVerificationPanel(
            error.data.email || ''
          );
        } else if (error.data?.accountDeactivated) {
          const panel = $('reactivation-panel');
          const emailInput = $('reactivation-email');
          const reactivateMessage = $('reactivation-message');

          if (emailInput) {
            emailInput.value = $('email').value.trim();
          }

          if (panel) {
            panel.hidden = false;
            window.BDFMotion?.animateReveal?.(panel);
            window.BDFMotion?.refreshLucideIcons?.(panel);
          }

          if (reactivateMessage) {
            reactivateMessage.textContent = 
              error.message;
            reactivateMessage.className = 'form-message is-error';
          }

        } else {
          message(error.message, true);
        }

      } finally {
        submit.disabled = false;
      }
    });
  }

  // EARLY ACCOUNT REACTIVATION
  const reactivationForm = $('reactivation-form');

  if (reactivationForm) {
    reactivationForm.addEventListener('submit', async (event) => {
      event.preventDefault();

      const submit = reactivationForm.querySelector('[type="submit"]');
      const email = $('reactivation-email').value.trim();
      const password = $('reactivation-password').value;
      const status = $('reactivation-message');

      submit.disabled = true;

      if (status) {
        status.textContent = 'Reactivating your account...';
        status.className = 'form-message';
      }

      try {
        const data = await api('/reactivate', {
          method: 'POST',
          body: JSON.stringify({ email, password })
        });

        if (status) {
          status.textContent =
            data.message || 'Account reactivated successfully.';
          status.className = 'form-message is-success';
        }

        goToDashboard(data.user);

      } catch (error) {
        if (status) {
          status.textContent = error.message;
          status.className = 'form-message is-error';
        }
      } finally {
        submit.disabled = false;
      }
    });
  }

  // Verify OTP
  if (verificationForm) {
    verificationForm.addEventListener('submit', async (event) => {
      event.preventDefault();

      const submit = verificationForm.querySelector('[type="submit"]');
      const otp = $('verification-otp').value.trim();

      submit.disabled = true;

      try {
        const data = await api('/verify-email', {
          method: 'POST',
          body: JSON.stringify({
            email: pendingVerificationEmail,
            otp
          })
        });

        if (verificationMessage) {
          verificationMessage.textContent = 'Email verified successfully!';
        }

        goToDashboard(data.user);

      } catch (error) {
        if (verificationMessage) {
          verificationMessage.textContent = error.message;
          verificationMessage.className = 'form-message is-error';
        }
      } finally {
        submit.disabled = false;
      }
    });
  }

  // Resend OTP
  const resendButton = $('resend-verification');

  if (resendButton) {
    resendButton.addEventListener('click', async () => {
      resendButton.disabled = true;

      try {
        const data = await api('/resend-verification', {
          method: 'POST',
          body: JSON.stringify({
            email: pendingVerificationEmail
          })
        });

        if (verificationMessage) {
          verificationMessage.textContent = data.message;
          verificationMessage.className = 'form-message is-success';
        }

      } catch (error) {
        if (verificationMessage) {
          verificationMessage.textContent = error.message;
          verificationMessage.className = 'form-message is-error';
        }
      } finally {
        resendButton.disabled = false;
      }
    });
  }
  window.handleGoogleCredential = async (response) => {
    try { const data = await api('/google', { method: 'POST', body: JSON.stringify({ credential: response.credential }) }); goToDashboard(data.user); }
    catch (error) { message(error.message, true); }
  };
  let googleInitialized = false;
  let lastGoogleButtonWidth = 0;
  let googleResizeObserverBound = false;

  function renderResponsiveGoogleButton(target) {
    if (!target || !window.google?.accounts?.id || !window.BDF_GOOGLE_CLIENT_ID) return;
    const container = target.parentElement || target;
    const measuredWidth =
      typeof container.getBoundingClientRect === 'function'
        ? container.getBoundingClientRect().width
        : (container.clientWidth || 0);
    const slotWidth = Math.floor(measuredWidth || 0);
    const safeTarget = slotWidth > 0 ? slotWidth - 24 : 280;
    const buttonWidth = Math.min(320, Math.max(200, safeTarget));

    if (buttonWidth === lastGoogleButtonWidth && target.childElementCount > 0) {
      return;
    }

    lastGoogleButtonWidth = buttonWidth;
    target.replaceChildren();
    window.google.accounts.id.renderButton(target, {
      type: 'standard',
      size: 'large',
      theme: 'outline',
      text: 'continue_with',
      shape: 'rectangular',
      width: buttonWidth
    });
  }

  window.initGoogleSignIn = () => {
    const target = $('google-signin');
    if (!target || !window.google?.accounts?.id || !window.BDF_GOOGLE_CLIENT_ID) return;

    if (!googleInitialized) {
      window.google.accounts.id.initialize({
        client_id: window.BDF_GOOGLE_CLIENT_ID,
        callback: window.handleGoogleCredential
      });
      googleInitialized = true;
    }

    renderResponsiveGoogleButton(target);

    if (!googleResizeObserverBound) {
      googleResizeObserverBound = true;
      let resizeTimer = null;
      window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          const currentTarget = $('google-signin');
          if (currentTarget) renderResponsiveGoogleButton(currentTarget);
        }, 150);
      });
    }
  };
  if (window.__bdfGoogleLoaded || window.google?.accounts?.id) {
    window.initGoogleSignIn();
  }
  const logout = $('logout');
  if (logout) logout.addEventListener('click', async () => { try { await api('/logout', { method: 'POST', body: '{}' }); } finally { location.href = 'login.html'; } });

  // =========================================
  // ACCOUNT SETTINGS - TEMPORARY DEACTIVATION
  // =========================================

  async function initAccountSettings() {
    const deactivateForm = $('deactivate-form');

    // Run only on Account Settings page
    if (!deactivateForm) return;

    const settingsMessage = $('settings-message');
    const durationSelect = $('deactivation-duration');
    const customField = $('custom-duration-field');
    const customDays = $('custom-days');
    const submitButton = $('deactivate-submit');

    function showSettingsMessage(text, error = false) {
      settingsMessage.textContent = text;
      settingsMessage.className =
        `form-message ${error ? 'is-error' : 'is-success'}`;
    }

    // Load current account details
    try {
      const { user } = await api('/me');

      $('account-status').textContent = 'Active';

      $('settings-account-role').textContent =
        user.role === 'donor' ? 'Blood Donor' :
        user.role === 'seeker' ? 'Blood Seeker' :
        'Administrator';

      $('deactivation-date').textContent = 'Not scheduled';

      if (user.role === 'admin') {
        deactivateForm.hidden = true;
        showSettingsMessage(
          'Administrator accounts cannot be temporarily deactivated.'
        );
      }

    } catch (error) {
      showSettingsMessage(
        'Please sign in to manage your account.',
        true
      );

      setTimeout(() => {
        window.location.href = 'login.html';
      }, 1500);

      return;
    }

    // Account Settings accessible section tabs
    const tabButtons = Array.from(document.querySelectorAll('[data-settings-tab]'));
    const panels = Array.from(document.querySelectorAll('[data-settings-panel]'));

    function activateSettingsTab(activeButton) {
      if (!activeButton) return;
      const targetId = activeButton.dataset.settingsTab;

      tabButtons.forEach((btn) => {
        const selected = btn === activeButton;
        btn.classList.toggle('is-active', selected);
        btn.setAttribute('aria-selected', String(selected));
      });

      panels.forEach((panel) => {
        const show = targetId === 'all' || panel.id === targetId;
        panel.hidden = !show;
        if (show && targetId !== 'all') {
          window.BDFMotion?.animateReveal?.(panel);
        }
      });
    }

    if (tabButtons.length && panels.length) {
      tabButtons.forEach((btn, idx) => {
        btn.addEventListener('click', () => activateSettingsTab(btn));
        btn.addEventListener('keydown', (event) => {
          let nextIdx = -1;
          if (event.key === 'ArrowRight') nextIdx = (idx + 1) % tabButtons.length;
          else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + tabButtons.length) % tabButtons.length;
          else if (event.key === 'Home') nextIdx = 0;
          else if (event.key === 'End') nextIdx = tabButtons.length - 1;
          if (nextIdx >= 0) {
            event.preventDefault();
            tabButtons[nextIdx].focus();
            activateSettingsTab(tabButtons[nextIdx]);
          }
        });
      });
    }

    // Show or hide custom duration input
    durationSelect.addEventListener('change', () => {
      const isCustom = durationSelect.value === 'custom';

      customField.hidden = !isCustom;
      customDays.required = isCustom;

      if (!isCustom) {
        customDays.value = '';
      } else {
        window.BDFMotion?.animateReveal?.(customField);
      }
    });

    // Submit deactivation request
    deactivateForm.addEventListener('submit', async (event) => {
      event.preventDefault();

      let durationDays;

      if (durationSelect.value === 'custom') {
        durationDays = Number(customDays.value);
      } else {
        durationDays = Number(durationSelect.value);
      }

      if (
        !Number.isInteger(durationDays) ||
        durationDays < 1 ||
        durationDays > 365
      ) {
        showSettingsMessage(
          'Please select a duration between 1 and 365 days.',
          true
        );
        return;
      }

      const confirmed = confirm(
        `Your account will be deactivated for ${durationDays} days. Continue?`
      );

      if (!confirmed) return;

      submitButton.disabled = true;
      showSettingsMessage('Deactivating your account...');

      try {
        const data = await api('/deactivate', {
          method: 'POST',
          body: JSON.stringify({ durationDays })
        });

        showSettingsMessage(
          data.message || 'Your account has been deactivated.'
        );

        setTimeout(() => {
          window.location.href = 'login.html';
        }, 1500);

      } catch (error) {
        showSettingsMessage(error.message, true);
        submitButton.disabled = false;
      }
    });
  }

  initAccountSettings();

  async function loadDashboard() {
    if (!$('dashboard-root') && !$('admin-root')) return;
    try {

      const { user } = await api('/me');


      // PROFILE PHOTO: PREVIEW AND UPLOAD
      const photoInput = $('profile-photo-input');
      const photoPreview = $('profile-photo-preview');
      const photoPlaceholder = $('profile-photo-placeholder');
      const photoButton = $('upload-profile-photo');
      const removePhotoButton = $('remove-profile-photo');
      const photoMessage = $('profile-photo-message');

      function showProfilePhoto(url) {
        if (!url || !photoPreview) return;

        photoPreview.src = url;
        photoPreview.hidden = false;

        if (photoPlaceholder) {
          photoPlaceholder.hidden = true;
        }

        const avatar = document.querySelector('.profile-avatar');

        if (avatar) {
          avatar.innerHTML = '';
          const img = document.createElement('img');
          img.src = url;
          img.alt = 'Profile photo';
          img.className = 'avatar-photo';
          avatar.appendChild(img);
        }
      }

      // Display previously uploaded photo
      if (user.profilePhotoUrl) {
        showProfilePhoto(user.profilePhotoUrl);
      }

      const showPhotoMessage = (text, state = '') => {
        if (!photoMessage) return;
        photoMessage.textContent = text;
        photoMessage.className = state ? `form-message is-${state}` : 'form-message';
      };

      // Preview selected image
      if (photoInput) {
        photoInput.addEventListener('change', () => {
          const file = photoInput.files[0];

          if (!file) return;

          if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
            showPhotoMessage('Only JPG, PNG and WEBP images are allowed.', 'error');
            photoInput.value = '';
            return;
          }

          if (file.size > 3 * 1024 * 1024) {
            showPhotoMessage('Image size must be below 3 MB.', 'error');
            photoInput.value = '';
            return;
          }

          showPhotoMessage('');

          const previewUrl = URL.createObjectURL(file);
          photoPreview.src = previewUrl;
          photoPreview.hidden = false;

          if (photoPlaceholder) {
            photoPlaceholder.hidden = true;
          }
        });
      }

      // Upload image to backend
      if (photoButton && photoInput) {
        photoButton.addEventListener('click', async () => {
          const file = photoInput.files[0];

          if (!file) {
            showPhotoMessage('Please select a photo first.', 'error');
            return;
          }

          const formData = new FormData();
          formData.append('profilePhoto', file);

          photoButton.disabled = true;
          showPhotoMessage('Uploading photo...');

          try {
            const data = await api('/profile/photo', {
              method: 'POST',
              body: formData
            });

            user.profilePhotoUrl = data.user.profilePhotoUrl;
            showProfilePhoto(user.profilePhotoUrl);

            showPhotoMessage('Profile photo updated successfully!', 'success');
            photoInput.value = '';

          } catch (error) {
            showPhotoMessage(error.message, 'error');
          } finally {
            photoButton.disabled = false;
          }
        });
      }

      // REMOVE PROFILE PHOTO
      if (removePhotoButton) {
        removePhotoButton.addEventListener('click', async () => {

          if (!user.profilePhotoUrl) {
            showPhotoMessage('No profile photo to remove.', 'error');
            return;
          }

          const confirmed = confirm(
            'Are you sure you want to permanently delete your profile photo?'
          );

          if (!confirmed) return;

          removePhotoButton.disabled = true;
          showPhotoMessage('Removing photo...');

          try {
            await api('/profile/photo', {
              method: 'DELETE'
            });

            user.profilePhotoUrl = '';

            if (photoPreview) {
              photoPreview.src = '';
              photoPreview.hidden = true;
            }

            if (photoPlaceholder) {
              photoPlaceholder.hidden = false;
            }

            const avatar = document.querySelector('.profile-avatar');

            if (avatar) {
              avatar.textContent =
                user.name.trim().charAt(0).toUpperCase() || 'U';
            }

            if (photoInput) {
              photoInput.value = '';
            }

            showPhotoMessage('Profile photo removed successfully!', 'success');

          } catch (error) {
            showPhotoMessage(error.message, 'error');

          } finally {
            removePhotoButton.disabled = false;
          }
        });
      }

      console.log("Dashboard user data:", user);

      // Welcome heading
      if ($('account-name')) {
        $('account-name').textContent = user.name || 'User';
      }

      // Profile card
      if ($('profile-name')) {
        $('profile-name').textContent = user.name || 'Not available';
      }

      if ($('profile-full-name')) {
        $('profile-full-name').textContent = user.name || 'Not available';
      }
      if ($('profile-card-name')) {
        $('profile-card-name').textContent = user.name || 'User';
      }

      if ($('profile-full-name')) {
        $('profile-full-name').textContent = user.name || 'Not available';
      }

      // Email
      if ($('account-email')) {
        $('account-email').textContent = user.email || '';
      }

      if ($('profile-email')) {
        $('profile-email').textContent = user.email || '';
      }

      // Account role
      const roleText =
        user.role === 'donor' ? 'Registered donor' :
          user.role === 'admin' ? 'Administrator' :
            'Blood Seeker';

      if ($('account-role')) {
        $('account-role').textContent = roleText;
      }

      if ($('profile-role')) {
        $('profile-role').textContent = roleText;
      }

      if ($('availability')) {
        $('availability').value = user.availability;
        $('availability').addEventListener('change', async (e) => {
          try { await api('/availability', { method: 'PATCH', body: JSON.stringify({ availability: e.target.value }) }); message('Availability updated.'); }
          catch (error) { message(error.message, true); }
        });
        if (user.role !== 'donor') $('availability-card').hidden = true;
      }
      if ($('new-request-card')) {
        if (user.role === 'donor') $('new-request-card').hidden = true;
        const directory = await api('/directory');
        const donorSelect = $('donor-choice');
        donorSelect.innerHTML = '<option value="">Select an available donor</option>' + directory.donors.map(d => `<option value="${d.id}">${escapeHtml(d.name)} · ${escapeHtml(d.bloodGroup)} · ${escapeHtml(d.district)}</option>`).join('');
        if (!directory.donors.length) donorSelect.innerHTML = '<option value="">No account donors are currently available</option>';
        $('new-request-form').addEventListener('submit', async e => {
          e.preventDefault(); const values = Object.fromEntries(new FormData(e.currentTarget).entries());
          try { await api('/requests', { method: 'POST', body: JSON.stringify(values) }); message('Your request has been submitted.'); e.currentTarget.reset(); await renderRequests(user); }
          catch (err) { message(err.message, true); }
        });
      }
      if ($('request-list')) await renderRequests(user);
      if ($('admin-root')) {
        if (user.role !== 'admin') throw new Error('This account does not have administrator access.');
        const [overview, users] = await Promise.all([api('/admin/overview'), api('/admin/users')]);
        const s = overview.stats || {};
        const adminStatsEl = $('admin-stats');
        const adminStatItems = [
          { label: 'Registered users', value: s.users, icon: 'users', tone: 'request-icon' },
          { label: 'Donors', value: s.donors, icon: 'heart', tone: 'donation-icon' },
          { label: 'Available donors', value: s.availableDonors, icon: 'user-check', tone: 'completed-icon' },
          { label: 'Blood requests', value: s.requests, icon: 'clipboard-list', tone: 'request-icon' },
          { label: 'Pending requests', value: s.pendingRequests, icon: 'clock', tone: 'pending-icon' },
          { label: 'Completed requests', value: s.completedDonations, icon: 'check-circle-2', tone: 'completed-icon' }
        ];
        adminStatsEl.innerHTML = adminStatItems.map((item, idx) => `
          <article class="stat-card stat-card--admin">
            <div class="stat-icon ${item.tone}" aria-hidden="true">
              <i data-lucide="${item.icon}" class="icon"></i>
            </div>
            <div class="stat-card-body">
              <span>${item.label}</span>
              <strong data-admin-stat="${idx}">0</strong>
            </div>
          </article>
        `).join('');
        window.BDFMotion?.refreshLucideIcons?.(adminStatsEl);
        window.BDFMotion?.animateCards?.(adminStatsEl.querySelectorAll('.stat-card'), { y: 10, staggerAmount: 0.18 });
        adminStatItems.forEach((item, idx) => {
          const valEl = adminStatsEl.querySelector(`[data-admin-stat="${idx}"]`);
          if (!valEl) return;
          if (window.BDFMotion?.countUp) window.BDFMotion.countUp(valEl, item.value);
          else valEl.textContent = String(item.value ?? 0);
        });

        // RENDER ADMIN USERS WITH SEARCH AND FILTERS
        const adminSearch = $('admin-user-search');
        const roleFilter = $('admin-role-filter');
        const statusFilter = $('admin-status-filter');
        const userCount = $('admin-user-count');
        let adminRowsAnimated = false;

        function renderAdminUsers() {
          const searchText = adminSearch.value.trim().toLowerCase();
          const selectedRole = roleFilter.value;
          const selectedStatus = statusFilter.value;

          const filteredUsers = users.users.filter(u => {
            const matchesSearch =
              u.name.toLowerCase().includes(searchText) ||
              u.email.toLowerCase().includes(searchText);

            const matchesRole =
              selectedRole === 'all' || u.role === selectedRole;

            const matchesStatus =
              selectedStatus === 'all' ||
              (selectedStatus === 'active' && u.is_active) ||
              (selectedStatus === 'suspended' && !u.is_active);

            return matchesSearch && matchesRole && matchesStatus;
          });

          const tbody = $('admin-users');
          tbody.innerHTML = filteredUsers.map(u => `
            <tr>
              <td>${escapeHtml(u.name)}</td>
              <td>${escapeHtml(u.email)}</td>
              <td>${escapeHtml(u.role)}</td>
              <td><span class="status-pill ${u.is_active ? 'status-pill--active' : 'status-pill--suspended'}">${u.is_active ? 'Active' : 'Suspended'}</span></td>
              <td>
                <button class="btn btn-small btn-secondary"
                  data-view-user-id="${u.id}">
                  <i data-lucide="eye" class="icon icon-sm" aria-hidden="true"></i>
                  <span>View Details</span>
                </button>
              
                <button class="btn btn-small ${u.is_active ? 'btn-urgent-outline' : 'btn-primary'}"
                  data-user-id="${u.id}"
                  data-active="${!u.is_active}">
                  <i data-lucide="${u.is_active ? 'user-x' : 'rotate-ccw'}" class="icon icon-sm" aria-hidden="true"></i>
                  <span>${u.is_active ? 'Suspend' : 'Restore'}</span>
                </button>
              </td>
            </tr>
          `).join('');

          userCount.textContent =
            `Showing ${filteredUsers.length} of ${users.users.length} accounts`;

          if (!filteredUsers.length) {
            tbody.innerHTML = `
              <tr>
                <td colspan="5" class="admin-empty-cell">
                  <span class="admin-empty-cell-inner">
                    <i data-lucide="search-x" class="icon icon-sm" aria-hidden="true"></i>
                    <span>No matching accounts found.</span>
                  </span>
                </td>
              </tr>`;
          }

          window.BDFMotion?.refreshLucideIcons?.(tbody);
          if (!adminRowsAnimated && filteredUsers.length) {
            adminRowsAnimated = true;
            window.BDFMotion?.animateCards?.(tbody.querySelectorAll('tr'), { y: 6, duration: 0.24, staggerAmount: 0.16 });
          }
        }

        // Listen for search and filter changes
        adminSearch.addEventListener('input', renderAdminUsers);
        roleFilter.addEventListener('change', renderAdminUsers);
        statusFilter.addEventListener('change', renderAdminUsers);

        // Initial rendering
        renderAdminUsers();
        $('admin-users').addEventListener('click', async e => { const b = e.target.closest('[data-user-id]'); if (!b) return; try { await api(`/admin/users/${b.dataset.userId}`, { method: 'PATCH', body: JSON.stringify({ active: b.dataset.active === 'true' }) }); location.reload(); } catch (err) { message(err.message, true); } });
        // VIEW INDIVIDUAL USER DETAILS
        const userModal = $('admin-user-modal');
        const userDetails = $('admin-user-details');
        const closeUserModal = $('close-user-modal');
        let lastModalTrigger = null;

        function setModalBackgroundInert(isInert) {
          Array.from(document.body.children).forEach(el => {
            if (el === userModal || el.tagName === 'SCRIPT') return;
            el.inert = isInert;
            if (isInert) {
              el.setAttribute('aria-hidden', 'true');
            } else {
              el.removeAttribute('aria-hidden');
            }
          });
        }

        function openAdminModal(trigger) {
          lastModalTrigger = trigger || null;
          setModalBackgroundInert(true);
          document.body.classList.add('admin-modal-open');
          userModal.hidden = false;
          window.BDFMotion?.refreshLucideIcons?.(userDetails);
          window.BDFMotion?.animateReveal?.(userModal.querySelector('.admin-modal-content'));
          closeUserModal.focus();
        }

        function closeAdminModal() {
          if (userModal.hidden) return;
          userModal.hidden = true;
          document.body.classList.remove('admin-modal-open');
          setModalBackgroundInert(false);
          if (lastModalTrigger && lastModalTrigger.isConnected) {
            lastModalTrigger.focus();
          }
          lastModalTrigger = null;
        }

        $('admin-users').addEventListener('click', e => {
          const button = e.target.closest('[data-view-user-id]');
          if (!button) return;

          const selectedUser = users.users.find(
            u => String(u.id) === button.dataset.viewUserId
          );

          if (!selectedUser) return;

          const photo = selectedUser.profile_photo_url;

          userDetails.innerHTML = `
            <div class="admin-user-profile">
        
              ${photo ? `
                <img
                  src="${escapeHtml(photo)}"
                  alt="Profile photo"
                  class="admin-user-photo"
                >
              ` : `
                <div class="admin-user-photo-placeholder" aria-hidden="true">
                  <i data-lucide="user" class="icon icon-lg"></i>
                </div>
              `}
        
              <h3>${escapeHtml(selectedUser.name)}</h3>
              <p>${escapeHtml(selectedUser.email)}</p>
            </div>
        
            <div class="admin-user-info">
              <p><strong>User ID:</strong> ${escapeHtml(selectedUser.id)}</p>
              <p><strong>Phone:</strong> ${escapeHtml(selectedUser.phone || 'Not provided')}</p>
              <p><strong>Role:</strong> ${escapeHtml(selectedUser.role)}</p>
              <p><strong>Blood Group:</strong> ${escapeHtml(selectedUser.blood_group || 'Not provided')}</p>
              <p><strong>Availability:</strong> ${escapeHtml(selectedUser.availability || 'Not specified')}</p>
              <p><strong>Account Status:</strong> <span class="status-pill ${selectedUser.is_active ? 'status-pill--active' : 'status-pill--suspended'}">${selectedUser.is_active ? 'Active' : 'Suspended'}</span></p>
              <p><strong>Registered:</strong> ${selectedUser.created_at
              ? new Date(selectedUser.created_at).toLocaleString()
              : 'Not available'
            }</p>
            </div>
          `;

          openAdminModal(button);
        });

        // CLOSE USER DETAILS MODAL
        closeUserModal.addEventListener('click', closeAdminModal);

        userModal.addEventListener('click', e => {
          if (e.target === userModal) {
            closeAdminModal();
          }
        });

        document.addEventListener('keydown', e => {
          if (userModal.hidden) return;
          if (e.key === 'Escape') {
            closeAdminModal();
            return;
          }
          if (e.key === 'Tab') {
            const focusable = Array.from(userModal.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'));
            if (!focusable.length) return;
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (!userModal.contains(document.activeElement)) {
              e.preventDefault();
              (e.shiftKey ? last : first).focus();
            } else if (e.shiftKey && document.activeElement === first) {
              e.preventDefault();
              last.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
              e.preventDefault();
              first.focus();
            }
          }
        });
      }
    } catch (error) { message(error.message, true); setTimeout(() => { location.href = $('admin-root') ? 'admin-login.html' : 'login.html'; }, 1200); }
  }
  let lastRequestRenderSignature = '';

  async function renderRequests(user) {
    const { requests } = await api('/requests');
    // Update dashboard statistics using actual request records
    const totalRequests = requests.length;
    const completedRequests = requests.filter(
      r => r.status === 'completed'
    ).length;
    const pendingRequests = requests.filter(
      r => r.status === 'pending'
    ).length;

    const setStatCount = (el, val) => {
      if (!el) return;
      if (window.BDFMotion?.countUp) window.BDFMotion.countUp(el, val);
      else el.textContent = String(val);
    };

    setStatCount($('stat-requests'), totalRequests);
    setStatCount($('stat-completed'), completedRequests);
    setStatCount($('stat-pending'), pendingRequests);

    // Verified donations need a separate verified-donation record.
    if ($('stat-donations')) {
      $('stat-donations').textContent = '0';
    }

    const requestList = $('request-list');
    if (!requestList) return;

    if (!requests.length) {
      lastRequestRenderSignature = '';
      if (window.BDFMotion?.createEmptyStateGraphic) {
        requestList.replaceChildren(
          window.BDFMotion.createEmptyStateGraphic('requests', 'No requests yet.')
        );
      } else {
        requestList.innerHTML = '<p class="muted">No requests yet.</p>';
      }
      requestList.onclick = null;
      return;
    }

    const signature = requests.map(r => `${r.id}:${r.status}`).join('|');
    const shouldAnimate = signature !== lastRequestRenderSignature;
    lastRequestRenderSignature = signature;

    const allowedRequestStatuses = new Set(['pending', 'accepted', 'in_progress', 'completed', 'rejected', 'cancelled']);
    requestList.innerHTML = requests.map(r => {
      const actions = user.role === 'donor' && r.status === 'pending' ? `<button class="btn btn-small" data-request-id="${r.id}" data-status="accepted">Accept</button> <button class="btn btn-small btn-secondary" data-request-id="${r.id}" data-status="rejected">Decline</button>` : user.role === 'donor' && r.status === 'accepted' ? `<button class="btn btn-small" data-request-id="${r.id}" data-status="in_progress">Mark in progress</button>` : user.role === 'donor' && r.status === 'in_progress' ? `<button class="btn btn-small" data-request-id="${r.id}" data-status="completed">Mark completed</button>` : user.role !== 'donor' && r.status === 'pending' ? `<button class="btn btn-small btn-secondary" data-request-id="${r.id}" data-status="cancelled">Cancel</button>` : '';
      const normalizedStatus = String(r.status || '').toLowerCase();
      const statusClass = allowedRequestStatuses.has(normalizedStatus) ? ` status-pill--${normalizedStatus}` : '';
      return `<article class="request-row"><div><strong>Request #${r.id}</strong><p class="request-row-meta"><i data-lucide="droplet" class="icon icon-sm" aria-hidden="true"></i><span>${escapeHtml(r.blood_group)} · ${escapeHtml(r.district)}, ${escapeHtml(r.state)}</span></p><small class="muted request-row-time">${new Date(r.created_at).toLocaleString()}</small></div><div class="request-row-side"><span class="status-pill${statusClass}">${escapeHtml(r.status.replace('_', ' '))}</span><div class="request-actions">${actions}</div></div></article>`;
    }).join('');
    window.BDFMotion?.refreshLucideIcons?.(requestList);
    if (shouldAnimate) {
      window.BDFMotion?.animateCards?.(requestList.querySelectorAll('.request-row'), { y: 8, duration: 0.28, staggerAmount: 0.16 });
    }
    requestList.onclick = async e => { const b = e.target.closest('[data-request-id]'); if (!b) return; try { await api(`/requests/${b.dataset.requestId}/status`, { method: 'PATCH', body: JSON.stringify({ status: b.dataset.status }) }); await renderRequests(user); } catch (err) { message(err.message, true); } };
  }
  function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  // =========================================
  // GLOBAL ACCOUNT MENU
  // =========================================

  async function initGlobalAccountMenu() {

    // Create account menu automatically on pages that don't have it
    if (!$('account-menu-trigger')) {
      const navLinks = document.querySelector('.navbar .nav-links');

      if (navLinks) {
        const signInLink = navLinks.querySelector('a[href="login.html"]');

        if (signInLink) {
          signInLink.id = 'auth-signin-link';
          signInLink.parentElement.id = 'auth-signin-item';
        }

        navLinks.insertAdjacentHTML('beforeend', `
          <li id="auth-profile-item" hidden>
            <button
              type="button"
              id="account-menu-trigger"
              class="account-menu-trigger"
              aria-label="Open account menu"
              aria-expanded="false"
              aria-controls="account-sidebar">
              <span id="nav-avatar" class="nav-avatar">U</span>
              <span id="nav-user-name">Account</span>
              <i data-lucide="chevron-down" class="icon icon-sm" aria-hidden="true"></i>
            </button>
          </li>
        `);

        document.body.insertAdjacentHTML('beforeend', `
          <div id="account-sidebar-overlay"
               class="account-sidebar-overlay"
               hidden></div>

          <aside id="account-sidebar"
                 class="account-sidebar"
                 aria-label="Account navigation"
                 aria-hidden="true"
                 inert>

            <div class="account-sidebar-header">
              <div class="account-sidebar-profile">
                <div class="sidebar-avatar" id="sidebar-avatar">U</div>

                <div class="sidebar-user-info">
                  <strong id="sidebar-user-name">Your account</strong>
                  <span id="sidebar-user-email">Loading...</span>
                  <span id="sidebar-user-role">Member</span>
                </div>
              </div>

              <button type="button"
                      id="account-sidebar-close"
                      class="account-sidebar-close"
                      aria-label="Close account menu">
                <i data-lucide="x" class="icon" aria-hidden="true"></i>
              </button>
            </div>

            <nav class="account-sidebar-nav" aria-label="Account menu">
              <p class="sidebar-menu-label">Account Menu</p>

              <a href="dashboard.html" class="sidebar-menu-link">
                <i data-lucide="layout-dashboard" class="icon" aria-hidden="true"></i>
                Dashboard
              </a>

              <a href="dashboard.html#profile-section" class="sidebar-menu-link">
                <i data-lucide="user" class="icon" aria-hidden="true"></i>
                My Profile
              </a>

              <a href="dashboard.html#request-list" class="sidebar-menu-link">
                <i data-lucide="clipboard-list" class="icon" aria-hidden="true"></i>
                My Blood Requests
              </a>

              <a href="dashboard.html#donation-history" class="sidebar-menu-link">
                <i data-lucide="heart" class="icon" aria-hidden="true"></i>
                Donation History
              </a>

              <a href="account-settings.html" class="sidebar-menu-link">
                <i data-lucide="settings" class="icon" aria-hidden="true"></i>
                Account Settings
              </a>

              <div class="sidebar-menu-divider"></div>

              <button type="button"
                      id="sidebar-logout"
                      class="sidebar-menu-link sidebar-logout">
                <i data-lucide="log-out" class="icon" aria-hidden="true"></i>
                Sign out
              </button>
            </nav>
          </aside>
        `);
        window.BDFMotion?.refreshLucideIcons?.(document.body);
      }
    }

    const trigger = $('account-menu-trigger');
    const sidebar = $('account-sidebar');
    const overlay = $('account-sidebar-overlay');
    const closeButton = $('account-sidebar-close');

    if (!trigger || !sidebar || !overlay) return;

    const openSidebar = () => {
      sidebar.classList.add('is-open');
      overlay.hidden = false;
      sidebar.setAttribute('aria-hidden', 'false');
      sidebar.inert = false;
      trigger.setAttribute('aria-expanded', 'true');
      document.body.classList.add('account-menu-open');
    };

    const closeSidebar = () => {
      sidebar.classList.remove('is-open');
      overlay.hidden = true;
      sidebar.setAttribute('aria-hidden', 'true');
      sidebar.inert = true;
      trigger.setAttribute('aria-expanded', 'false');
      document.body.classList.remove('account-menu-open');
    };

    trigger.addEventListener('click', openSidebar);
    closeButton?.addEventListener('click', closeSidebar);
    overlay.addEventListener('click', closeSidebar);

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeSidebar();
    });

    // Check existing login session on every page
    try {
      const { user } = await api('/me');

      if (!user) throw new Error('No active session');

      $('auth-signin-item')?.setAttribute('hidden', '');

      const profileItem = $('auth-profile-item');
      if (profileItem) profileItem.hidden = false;

      const name = user.name || 'User';
      const email = user.email || '';
      const initial = name.trim().charAt(0).toUpperCase() || 'U';
      // DISPLAY PROFILE PHOTO IN ACCOUNT MENU
      function updateAvatar(element, photoUrl, initial) {
        if (!element) return;

        if (photoUrl) {
          const img = document.createElement('img');
          img.src = photoUrl;
          img.alt = 'Profile photo';
          img.className = 'account-avatar-photo';

          element.replaceChildren(img);
        } else {
          element.textContent = initial;
        }
      }

      updateAvatar($('nav-avatar'), user.profilePhotoUrl, initial);
      updateAvatar($('sidebar-avatar'), user.profilePhotoUrl, initial);

      if ($('nav-user-name')) $('nav-user-name').textContent = name;
      if ($('sidebar-user-name')) $('sidebar-user-name').textContent = name;
      if ($('sidebar-user-email')) $('sidebar-user-email').textContent = email;

      const roleText =
        user.role === 'donor' ? 'Blood Donor' :
          user.role === 'admin' ? 'Administrator' :
            'Blood Seeker';

      if ($('sidebar-user-role')) {
        $('sidebar-user-role').textContent = roleText;
      }

    } catch (error) {
      const profileItem = $('auth-profile-item');
      if (profileItem) profileItem.hidden = true;

      const signinItem = $('auth-signin-item');
      if (signinItem) signinItem.hidden = false;
    }

    // Sidebar logout
    const sidebarLogout = $('sidebar-logout');

    if (sidebarLogout) {
      sidebarLogout.addEventListener('click', async () => {
        sidebarLogout.disabled = true;

        try {
          await api('/logout', {
            method: 'POST',
            body: '{}'
          });
        } catch (error) {
          console.error('Logout error:', error);
        } finally {
          window.location.href = 'login.html';
        }
      });
    }
  }

  initGlobalAccountMenu();

  loadDashboard();
})();
