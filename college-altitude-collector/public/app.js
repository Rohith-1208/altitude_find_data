(() => {
  // State
  let currentGpsReading = null;
  let slotSummariesToday = [];

  // DOM Elements
  const currentDateBadge = document.getElementById('currentDateBadge');
  const totalRatioBadge = document.getElementById('totalRatioBadge');
  const statCollected = document.getElementById('statCollected');
  const statExpected = document.getElementById('statExpected');
  const statRemaining = document.getElementById('statRemaining');
  const statPercentage = document.getElementById('statPercentage');

  const morningCount = document.getElementById('morningCount');
  const morningBar = document.getElementById('morningBar');
  const afternoonCount = document.getElementById('afternoonCount');
  const afternoonBar = document.getElementById('afternoonBar');
  const eveningCount = document.getElementById('eveningCount');
  const eveningBar = document.getElementById('eveningBar');

  const notificationBanner = document.getElementById('notificationBanner');
  const notificationMessage = document.getElementById('notificationMessage');
  const notificationClose = document.getElementById('notificationClose');

  const excelSyncBanner = document.getElementById('excelSyncBanner');
  const excelSyncText = document.getElementById('excelSyncText');
  const retryExcelSyncBtn = document.getElementById('retryExcelSyncBtn');

  const collectionForm = document.getElementById('collectionForm');
  const slotStatusBadge = document.getElementById('slotStatusBadge');
  const refreshGpsBtn = document.getElementById('refreshGpsBtn');
  const gpsSpinner = document.getElementById('gpsSpinner');
  const refreshGpsText = document.getElementById('refreshGpsText');
  const gpsErrorBox = document.getElementById('gpsErrorBox');

  const displayAltitude = document.getElementById('displayAltitude');
  const displayDate = document.getElementById('displayDate');
  const displayTime = document.getElementById('displayTime');

  const saveReadingBtn = document.getElementById('saveReadingBtn');
  const saveSpinner = document.getElementById('saveSpinner');
  const saveReadingText = document.getElementById('saveReadingText');

  const filterDate = document.getElementById('filterDate');
  const filterFloor = document.getElementById('filterFloor');
  const clearFiltersBtn = document.getElementById('clearFiltersBtn');
  const historyLoading = document.getElementById('historyLoading');
  const averagesTableBody = document.getElementById('averagesTableBody');
  const historyTableBody = document.getElementById('historyTableBody');

  const menuToggleBtn = document.getElementById('menuToggleBtn');
  const navDropdown = document.getElementById('navDropdown');
  const navItems = document.querySelectorAll('.nav-item[data-view]');
  const viewPanels = document.querySelectorAll('.view-panel');
  const goToCollectBtn = document.getElementById('goToCollectBtn');
  const backDashboardBtns = document.querySelectorAll('[data-back-dashboard]');

  function closeMenu() {
    navDropdown.classList.add('hidden');
    menuToggleBtn.setAttribute('aria-expanded', 'false');
  }

  function switchView(viewName) {
    viewPanels.forEach((panel) => {
      panel.classList.toggle('hidden', panel.id !== `view-${viewName}`);
    });
    navItems.forEach((item) => {
      item.classList.toggle('active', item.getAttribute('data-view') === viewName);
    });
    closeMenu();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function getLocalDateString(dateObj = new Date()) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function getLocalTimeString(dateObj = new Date()) {
    const hh = String(dateObj.getHours()).padStart(2, '0');
    const mm = String(dateObj.getMinutes()).padStart(2, '0');
    const ss = String(dateObj.getSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  }

  function formatDisplayDate(dateStr) {
    if (!dateStr) return '--';
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString(undefined, {
      weekday: 'short',
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  }

  function showNotification(message, type = 'success') {
    notificationBanner.className = `notification ${type}`;
    notificationMessage.textContent = message;
    notificationBanner.classList.remove('hidden');
  }

  function hideNotification() {
    notificationBanner.classList.add('hidden');
  }

  function showGpsError(message) {
    gpsErrorBox.textContent = message;
    gpsErrorBox.classList.remove('hidden');
  }

  function hideGpsError() {
    gpsErrorBox.classList.add('hidden');
    gpsErrorBox.textContent = '';
  }

  function getSelectedValue(name) {
    const checked = document.querySelector(`input[name="${name}"]:checked`);
    return checked ? checked.value : '';
  }

  function updateSlotStatus() {
    const session = getSelectedValue('session');
    const floor = getSelectedValue('floor');
    const position = getSelectedValue('position');

    const slot = slotSummariesToday.find(
      (s) => s.session === session && s.floor === floor && s.position === position
    );

    if (!slot || slot.count === 0) {
      slotStatusBadge.textContent = '0/3 samples recorded';
      slotStatusBadge.className = 'slot-status slot-open';
    } else if (slot.count < 3) {
      slotStatusBadge.textContent = `${slot.count}/3 samples (Avg: ${Number(slot.avgAltitude).toFixed(2)} m)`;
      slotStatusBadge.className = 'slot-status slot-open';
    } else {
      slotStatusBadge.textContent = `3/3 complete (Avg: ${Number(slot.avgAltitude).toFixed(2)} m)`;
      slotStatusBadge.className = 'slot-status slot-done';
    }
  }

  function resetGpsDisplay() {
    currentGpsReading = null;
    displayAltitude.textContent = '--';
    displayDate.textContent = '--';
    displayTime.textContent = '--';
    saveReadingBtn.disabled = true;
  }

  async function fetchJson(url, options = {}) {
    const response = await fetch(url, options);
    const rawText = await response.text();
    let data = null;

    if (rawText) {
      try {
        data = JSON.parse(rawText);
      } catch {
        throw new Error(
          `Server returned a non-JSON response (HTTP ${response.status}). Make sure npm start and the tunnel are running.`
        );
      }
    }

    if (!response.ok) {
      throw new Error((data && data.error) || `Request failed (HTTP ${response.status}).`);
    }

    return data || {};
  }

  async function loadDashboard() {
    const today = getLocalDateString();
    currentDateBadge.textContent = formatDisplayDate(today);

    try {
      const data = await fetchJson(`/api/dashboard?date=${encodeURIComponent(today)}`);

      statCollected.textContent = data.collectedTotal;
      statExpected.textContent = data.expectedTotal;
      statRemaining.textContent = data.remaining;
      statPercentage.textContent = `${data.completionPercentage}%`;
      totalRatioBadge.textContent = `Total: ${data.collectedTotal}/${data.expectedTotal}`;

      const m = data.sessions.Morning.collected;
      const a = data.sessions.Afternoon.collected;
      const e = data.sessions.Evening.collected;

      const mExp = data.sessions.Morning.expected;
      const aExp = data.sessions.Afternoon.expected;
      const eExp = data.sessions.Evening.expected;

      morningCount.textContent = `${m}/${mExp}`;
      morningBar.style.width = `${Math.min(100, (m / mExp) * 100)}%`;

      afternoonCount.textContent = `${a}/${aExp}`;
      afternoonBar.style.width = `${Math.min(100, (a / aExp) * 100)}%`;

      eveningCount.textContent = `${e}/${eExp}`;
      eveningBar.style.width = `${Math.min(100, (e / eExp) * 100)}%`;

      slotSummariesToday = data.slotSummaries || [];
      updateSlotStatus();

      if (data.pendingExcelSyncCount > 0) {
        excelSyncText.textContent = `${data.pendingExcelSyncCount} saved reading(s) waiting to sync to College_Altitude_Dataset.xlsx.`;
        excelSyncBanner.classList.remove('hidden');
      } else {
        excelSyncBanner.classList.add('hidden');
      }
    } catch (err) {
      showNotification(err.message || 'Unable to load dashboard data.', 'error');
    }
  }

  async function loadHistory() {
    historyLoading.classList.remove('hidden');

    const params = new URLSearchParams();
    if (filterDate.value) {
      params.set('date', filterDate.value);
    }
    if (filterFloor.value && filterFloor.value !== 'All') {
      params.set('floor', filterFloor.value);
    }

    try {
      const data = await fetchJson(`/api/readings?${params.toString()}`);

      const averages = data.averages || [];
      if (averages.length === 0) {
        averagesTableBody.innerHTML =
          '<tr><td colspan="6" class="empty-state">No slot averages match the selected filters.</td></tr>';
      } else {
        averagesTableBody.innerHTML = averages
          .map((row) => {
            const avg = Number(row.avg_altitude).toFixed(2);
            const count = Number(row.sample_count);

            return `
              <tr>
                <td>${escapeHtml(row.collection_date)}</td>
                <td>${escapeHtml(row.session)}</td>
                <td>${escapeHtml(row.floor)}</td>
                <td>${escapeHtml(row.position)}</td>
                <td>${count}/3</td>
                <td><strong>${avg} m</strong></td>
              </tr>
            `;
          })
          .join('');
      }

      const readings = data.readings || [];
      if (readings.length === 0) {
        historyTableBody.innerHTML =
          '<tr><td colspan="8" class="empty-state">No readings match the selected filters.</td></tr>';
        return;
      }

      historyTableBody.innerHTML = readings
        .map((row) => {
          const alt = Number(row.altitude).toFixed(2);
          const sampleNo = Number(row.sample_number || 1);

          return `
            <tr>
              <td>${escapeHtml(row.collection_date)}</td>
              <td>${escapeHtml(row.session)}</td>
              <td>${escapeHtml(row.floor)}</td>
              <td>${escapeHtml(row.position)}</td>
              <td>${sampleNo}/3</td>
              <td><strong>${alt} m</strong></td>
              <td>${escapeHtml(row.collection_time)}</td>
              <td>
                <button
                  type="button"
                  class="btn btn-delete"
                  data-id="${Number(row.id)}"
                  data-label="${escapeHtml(row.floor)} (${escapeHtml(row.position)}, ${escapeHtml(row.session)}, Sample ${sampleNo}/3 on ${escapeHtml(row.collection_date)})"
                >
                  Delete
                </button>
              </td>
            </tr>
          `;
        })
        .join('');
    } catch (err) {
      showNotification(err.message || 'Unable to load reading history.', 'error');
    } finally {
      historyLoading.classList.add('hidden');
    }
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function handleRefreshGps() {
    hideGpsError();
    hideNotification();

    if (!('geolocation' in navigator)) {
      resetGpsDisplay();
      showGpsError('Geolocation is not supported by your browser.');
      return;
    }

    refreshGpsBtn.disabled = true;
    gpsSpinner.classList.remove('hidden');
    refreshGpsText.textContent = 'ACQUIRING GPS...';
    saveReadingBtn.disabled = true;

    navigator.geolocation.getCurrentPosition(
      (position) => {
        refreshGpsBtn.disabled = false;
        gpsSpinner.classList.add('hidden');
        refreshGpsText.textContent = 'REFRESH GPS';

        const { altitude } = position.coords;

        // Strictly reject null or undefined altitude; never substitute 0
        if (altitude === null || altitude === undefined || !Number.isFinite(altitude)) {
          resetGpsDisplay();
          showGpsError(
            'GPS altitude is unavailable (null) on this device or location. Please move near a window/open area and try REFRESH GPS again.'
          );
          return;
        }

        const now = new Date();
        const collectionDate = getLocalDateString(now);
        const collectionTime = getLocalTimeString(now);

        currentGpsReading = {
          altitude: Number(altitude.toFixed(3)),
          collection_date: collectionDate,
          collection_time: collectionTime
        };

        displayAltitude.textContent = `${Number(altitude).toFixed(2)} m`;
        displayDate.textContent = collectionDate;
        displayTime.textContent = collectionTime;

        saveReadingBtn.disabled = false;
      },
      (error) => {
        refreshGpsBtn.disabled = false;
        gpsSpinner.classList.add('hidden');
        refreshGpsText.textContent = 'REFRESH GPS';
        resetGpsDisplay();

        let message = 'Unable to retrieve GPS location.';
        if (error.code === error.PERMISSION_DENIED) {
          message = 'Location permission was denied. Please allow location access and try again.';
        } else if (error.code === error.POSITION_UNAVAILABLE) {
          message = 'GPS position is currently unavailable. Ensure GPS/Location services are enabled.';
        } else if (error.code === error.TIMEOUT) {
          message = 'GPS request timed out after 30 seconds. Please try REFRESH GPS again.';
        }
        showGpsError(message);
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 30000
      }
    );
  }

  async function handleSaveReading(event) {
    event.preventDefault();
    hideNotification();

    if (!currentGpsReading || currentGpsReading.altitude === null) {
      showNotification('Please click REFRESH GPS to obtain a valid altitude reading first.', 'error');
      return;
    }

    const session = getSelectedValue('session');
    const floor = getSelectedValue('floor');
    const position = getSelectedValue('position');

    const payload = {
      collection_date: currentGpsReading.collection_date,
      collection_time: currentGpsReading.collection_time,
      session,
      floor,
      position,
      altitude: currentGpsReading.altitude
    };

    saveReadingBtn.disabled = true;
    saveSpinner.classList.remove('hidden');
    saveReadingText.textContent = 'SAVING...';

    try {
      const data = await fetchJson('/api/readings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const sampleNo = data.reading?.sample_number || 1;
      if (data.excelSynced) {
        showNotification(
          `Saved Sample ${sampleNo}/3: ${floor} (${position}, ${session}) — ${Number(payload.altitude).toFixed(2)} m`,
          'success'
        );
      } else {
        showNotification(
          data.message || 'Saved to database, but Excel update failed. Use Retry Excel Sync.',
          'warning'
        );
      }

      resetGpsDisplay();
      await Promise.all([loadDashboard(), loadHistory()]);
    } catch (err) {
      showNotification(err.message || 'Error saving reading.', 'error');
      saveReadingBtn.disabled = false;
    } finally {
      saveSpinner.classList.add('hidden');
      saveReadingText.textContent = 'SAVE READING';
    }
  }

  async function handleRetryExcelSync() {
    retryExcelSyncBtn.disabled = true;
    retryExcelSyncBtn.textContent = 'Syncing...';

    try {
      const data = await fetchJson('/api/excel/retry-sync', { method: 'POST' });

      showNotification(data.message || 'Excel workbook synced.', 'success');
      await loadDashboard();
    } catch (err) {
      showNotification(err.message || 'Excel sync failed.', 'error');
    } finally {
      retryExcelSyncBtn.disabled = false;
      retryExcelSyncBtn.textContent = 'Retry Excel Sync';
    }
  }

  async function handleDeleteReading(button) {
    const id = button.getAttribute('data-id');
    const label = button.getAttribute('data-label') || 'this reading';
    if (!id) return;

    const confirmed = window.confirm(`Delete reading for ${label}?`);
    if (!confirmed) return;

    button.disabled = true;
    button.textContent = 'Deleting...';
    hideNotification();

    try {
      await fetchJson(`/api/readings/${encodeURIComponent(id)}`, {
        method: 'DELETE'
      });

      showNotification(`Deleted: ${label}`, 'success');
      await Promise.all([loadDashboard(), loadHistory()]);
    } catch (err) {
      showNotification(err.message || 'Error deleting reading.', 'error');
      button.disabled = false;
      button.textContent = 'Delete';
    }
  }

  // Event Listeners
  menuToggleBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    const isHidden = navDropdown.classList.contains('hidden');
    navDropdown.classList.toggle('hidden', !isHidden);
    menuToggleBtn.setAttribute('aria-expanded', String(isHidden));
  });

  document.addEventListener('click', (event) => {
    if (!navDropdown.contains(event.target) && event.target !== menuToggleBtn) {
      closeMenu();
    }
  });

  navItems.forEach((item) => {
    item.addEventListener('click', () => {
      switchView(item.getAttribute('data-view'));
    });
  });

  goToCollectBtn.addEventListener('click', () => {
    switchView('collect');
  });

  backDashboardBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      switchView('dashboard');
    });
  });

  notificationClose.addEventListener('click', hideNotification);
  refreshGpsBtn.addEventListener('click', handleRefreshGps);
  collectionForm.addEventListener('submit', handleSaveReading);
  retryExcelSyncBtn.addEventListener('click', handleRetryExcelSync);

  historyTableBody.addEventListener('click', (event) => {
    const deleteBtn = event.target.closest('.btn-delete');
    if (deleteBtn) {
      handleDeleteReading(deleteBtn);
    }
  });

  document
    .querySelectorAll('input[name="session"], input[name="floor"], input[name="position"]')
    .forEach((el) => {
      el.addEventListener('change', updateSlotStatus);
    });

  filterDate.addEventListener('change', loadHistory);
  filterFloor.addEventListener('change', loadHistory);
  clearFiltersBtn.addEventListener('click', () => {
    filterDate.value = '';
    filterFloor.value = 'All';
    loadHistory();
  });

  // Initial Load
  loadDashboard();
  loadHistory();

  // Register PWA Service Worker
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
  }
})();
