// index.html — script de la page (extrait du HTML)
// ── Onboarding Wizard ──────────────────────────────────────────────────────
import { supabase } from '../supabase.js';

(async () => {
  function obEsc(s) { return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

  // Check if onboarding needed
  const [profileRes, nutRes] = await Promise.all([
    supabase.from('user_profiles').select('onboarding_completed').maybeSingle(),
    supabase.from('nutrition_profile').select('user_id').maybeSingle()
  ]);
  // Existing users have a nutrition_profile — skip wizard
  if (nutRes.data || (profileRes.data && profileRes.data.onboarding_completed)) return;

  const overlay = document.getElementById('obOverlay');
  overlay.classList.remove('ob-hidden');
  document.body.style.overflow = 'hidden';

  let currentScreen = 1;
  const TOTAL = 6;

  const dotsEl = document.getElementById('obDots');
  function renderDots() {
    dotsEl.innerHTML = '';
    for (let i = 1; i <= TOTAL; i++) {
      const d = document.createElement('div');
      d.className = 'ob-dot' + (i === currentScreen ? ' active' : '');
      dotsEl.appendChild(d);
    }
  }
  renderDots();

  function goTo(n) {
    document.getElementById('obScreen' + currentScreen).classList.remove('active');
    currentScreen = n;
    document.getElementById('obScreen' + n).classList.add('active');
    renderDots();
    overlay.scrollTop = 0;
  }

  // ── Segment helpers ──
  function setupSeg(el) {
    el.querySelectorAll('.ob-seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        el.querySelectorAll('.ob-seg-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });
  }
  function segVal(el) { const b = el.querySelector('.ob-seg-btn.active'); return b ? b.dataset.val : null; }

  function setupOptRow(el) {
    el.querySelectorAll('.ob-opt').forEach(opt => {
      opt.addEventListener('click', () => {
        el.querySelectorAll('.ob-opt').forEach(o => o.classList.remove('selected'));
        opt.classList.add('selected');
      });
    });
  }
  function optVal(el) { const o = el.querySelector('.ob-opt.selected'); return o ? o.dataset.val : null; }

  setupSeg(document.getElementById('obSexSeg'));
  setupOptRow(document.getElementById('obActivityRow'));
  setupOptRow(document.getElementById('obGoalRow'));
  setupSeg(document.getElementById('obUnitSeg'));

  // ── Toggle helper ──
  function setupToggle(toggleEl, cb) {
    toggleEl.addEventListener('click', () => {
      toggleEl.classList.toggle('on');
      cb(toggleEl.classList.contains('on'));
    });
  }

  // ── Screen 1 ──
  document.getElementById('obNext1').addEventListener('click', () => goTo(2));

  // ── Screen 2: Feature showcase ──
  document.getElementById('obNext2').addEventListener('click', () => goTo(3));

  // ── Screen 3: Nutrition ──
  document.getElementById('obSkip3').addEventListener('click', () => goTo(4));
  document.getElementById('obNext3').addEventListener('click', () => goTo(4));

  // ── Screen 4: Gym ──
  let selectedProgramId = null;
  let programsLoaded = false;

  setupToggle(document.getElementById('obProgToggle'), async (on) => {
    document.getElementById('obProgWrap').style.display = on ? 'block' : 'none';
    if (!on || programsLoaded) return;
    programsLoaded = true;
    const { loadPublicPrograms } = await import('../programs-data.js');
    const programs = await loadPublicPrograms().catch(() => []);
    const list = document.getElementById('obProgList');
    if (!programs.length) {
      list.innerHTML = '<div style="font-size:12px;color:var(--text-tertiary);text-align:center;padding:12px">Aucun programme pour l’instant.</div>';
      return;
    }
    list.innerHTML = programs.slice(0, 8).map(p => `
      <div class="ob-prog-card" data-id="${obEsc(p.id)}">
        <div class="ob-prog-radio"></div>
        <div>
          <div class="ob-prog-name">${obEsc(p.name)}</div>
          <div class="ob-prog-meta">${[p.duration_weeks ? p.duration_weeks + ' wks' : '', p.goal, p.level].filter(Boolean).join(' · ')}</div>
        </div>
      </div>`).join('');
    list.querySelectorAll('.ob-prog-card').forEach(card => {
      card.addEventListener('click', () => {
        list.querySelectorAll('.ob-prog-card').forEach(c => c.classList.remove('selected'));
        card.classList.add('selected');
        selectedProgramId = card.dataset.id;
      });
    });
  });

  document.getElementById('obSkip4').addEventListener('click', () => goTo(5));
  document.getElementById('obNext4').addEventListener('click', () => goTo(5));

  // ── Screen 5: Running ──
  setupToggle(document.getElementById('obRunToggle'), (on) => {
    document.getElementById('obRunWrap').style.display = on ? 'block' : 'none';
  });

  document.getElementById('obSkip5').addEventListener('click', () => goTo(6));
  document.getElementById('obNext5').addEventListener('click', () => goTo(6));

  // ── Screen 6: Habits ──
  const PRESET_HABITS = [
    { icon: '💧', name: 'Boire de l’eau' },
    { icon: '🏋️', name: 'Work out' },
    { icon: '🏃', name: 'RUN / CARDIO 5 km' },
    { icon: '📚', name: 'Lire 30 min' },
    { icon: '🧘', name: 'Stretch' },
    { icon: '😴', name: 'Sleep 8h' },
    { icon: '🥗', name: 'Hit calories' },
  ];

  const habitGrid = document.getElementById('obHabitGrid');
  habitGrid.innerHTML = PRESET_HABITS.map((h, i) => `
    <div class="ob-habit-chip" data-idx="${i}">
      <span class="ob-habit-chip-icon">${h.icon}</span>
      <span>${obEsc(h.name)}</span>
    </div>`).join('');
  habitGrid.querySelectorAll('.ob-habit-chip').forEach(chip => {
    chip.addEventListener('click', () => chip.classList.toggle('selected'));
  });

  document.getElementById('obSkip6').addEventListener('click', () => finish(true));
  document.getElementById('obNext6').addEventListener('click', () => finish(false));

  async function finish(skip) {
    const btn = document.getElementById('obNext6');
    btn.disabled = true; btn.textContent = 'Saving…';

    try {
      const { data: { user } } = await supabase.auth.getUser();

      // Always save user_profiles with onboarding_completed = true
      const displayName = document.getElementById('obName').value.trim() || null;
      await supabase.from('user_profiles').upsert(
        { user_id: user.id, display_name: displayName, onboarding_completed: true },
        { onConflict: 'user_id' }
      );

      if (!skip) {
        // Screen 2: nutrition profile
        const weight = parseFloat(document.getElementById('obWeight').value);
        const height = parseFloat(document.getElementById('obHeight').value);
        const age    = parseInt(document.getElementById('obAge').value, 10);
        if (weight && height && age) {
          const { upsertProfile } = await import('../nutrition-data.js');
          await upsertProfile({
            weight_kg: weight, height_cm: height, age,
            sex: segVal(document.getElementById('obSexSeg')) || 'male',
            activity_level: optVal(document.getElementById('obActivityRow')) || 'moderate',
            goal: optVal(document.getElementById('obGoalRow')) || 'maintain',
          });
        }

        // Screen 3: gym profile + optional program
        const { saveGymProfile } = await import('../gym-data.js');
        await saveGymProfile({ units: segVal(document.getElementById('obUnitSeg')) || 'kg' });

        if (selectedProgramId) {
          const { copyProgramToMine, setActiveProgram } = await import('../programs-data.js');
          const newProg = await copyProgramToMine(selectedProgramId);
          if (newProg && newProg.id) await setActiveProgram(newProg.id);
        }

        // Screen 4: running shoe
        if (document.getElementById('obRunToggle').classList.contains('on')) {
          const shoeName  = document.getElementById('obShoeName').value.trim();
          const shoeBrand = document.getElementById('obShoeBrand').value.trim();
          if (shoeName) {
            const { addShoe } = await import('../running-data.js');
            await addShoe({ name: shoeName, brand: shoeBrand || null, is_active: true });
          }
        }

        // Screen 5: habits
        const selected = habitGrid.querySelectorAll('.ob-habit-chip.selected');
        if (selected.length) {
          const { addHabit } = await import('../habits-data.js');
          let idx = 0;
          for (const chip of selected) {
            const h = PRESET_HABITS[parseInt(chip.dataset.idx, 10)];
            await addHabit({ name: h.name, icon: h.icon, active: true, order_index: idx++ });
          }
        }

        // Optional monthly objective
        const objTitle = document.getElementById('obObjTitle').value.trim();
        if (objTitle) {
          const { addMonthlyObjective } = await import('../objectives-data.js');
          const now = new Date();
          await addMonthlyObjective({ title: objTitle, year: now.getFullYear(), month: now.getMonth() + 1 });
        }
      }

      // Close wizard + show banner
      overlay.classList.add('ob-hidden');
      document.body.style.overflow = '';

      const banner = document.getElementById('obWelcomeBanner');
      banner.classList.add('show');
      const dismiss = () => banner.classList.remove('show');
      banner.addEventListener('click', dismiss, { once: true });
      setTimeout(dismiss, 5000);

      // Refresh dashboard data
      window.dispatchEvent(new CustomEvent('rowprogress'));

    } catch (err) {
      console.error('Onboarding error:', err);
      btn.disabled = false; btn.textContent = 'Terminer →';
    }
  }
})();
