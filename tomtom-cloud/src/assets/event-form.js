
for (const f of document.querySelectorAll('form.evform')) {
  const q = (s) => f.querySelector(s);
  const conv = q('.conv');
  let last = null, seq = 0;
  const isLunar = () => q('input[name=cal]:checked').value === 'lunar';
  async function update() {
    const lunar = isLunar(), rec = q('input[name=is_recurring]').checked;
    q('.solar-in').style.display = lunar ? 'none' : '';
    q('.lunar-in').style.display = lunar ? '' : 'none';
    q('.lyear').style.display = rec ? 'none' : '';
    const params = lunar
      ? { lday: q('[name=lday]').value, lmonth: q('[name=lmonth]').value, lyear: f.dataset.lyear, recurring: rec ? '1' : '' }
      : { date: q('[name=date]').value };
    const my = ++seq;
    try {
      const r = await fetch('/convert?' + new URLSearchParams(params));
      const j = await r.json();
      if (my !== seq) return;
      last = r.ok ? j : null;
      conv.textContent = r.ok ? j.text : (j.error || '');
    } catch (err) { if (my === seq) { last = null; conv.textContent = ''; } }
  }
  for (const radio of f.querySelectorAll('input[name=cal]')) {
    radio.addEventListener('change', () => {
      if (last && isLunar() && last.lunar && !last.lunar.leap) {
        q('[name=lday]').value = last.lunar.day; q('[name=lmonth]').value = last.lunar.month;
      } else if (last && !isLunar() && last.date) {
        q('[name=date]').value = last.date;
      }
      update();
    });
  }
  for (const el of f.querySelectorAll('[name=date],[name=lday],[name=lmonth],[name=is_recurring]')) el.addEventListener('change', update);
  update();
}
