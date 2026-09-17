const pool = require('../config/db');

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function to12Hour(hour, minute) {
  const period = hour >= 12 ? 'PM' : 'AM';
  const h = hour % 12 === 0 ? 12 : hour % 12;
  const m = minute.toString().padStart(2, '0');
  return `${h}:${m} ${period}`;
}

async function getAvailableSlotsForDate(dateStr) {
  const settingsResult = await pool.query('SELECT * FROM business_settings WHERE id = 1');
  const settings = settingsResult.rows[0];
  if (!settings) throw new Error('Business settings not configured.');

  const targetDate = new Date(dateStr + 'T00:00:00');
  const dayName = DAY_NAMES[targetDate.getDay()];
  const workingDays = settings.working_days.split(',').map((d) => d.trim());

  if (!workingDays.includes(dayName)) {
    return { date: dateStr, isWorkingDay: false, slots: [] };
  }

  const blockedResult = await pool.query(
    'SELECT * FROM blocked_dates WHERE blocked_date = $1',
    [dateStr]
  );
  if (blockedResult.rows.length > 0) {
    return { date: dateStr, isWorkingDay: false, reason: blockedResult.rows[0].reason, slots: [] };
  }

  const [startH, startM] = settings.start_time.split(':').map(Number);
  const [endH, endM] = settings.end_time.split(':').map(Number);
  const duration = settings.slot_duration_minutes;

  const slots = [];
  let cursorH = startH;
  let cursorM = startM;

  while (cursorH < endH || (cursorH === endH && cursorM < endM)) {
    slots.push(to12Hour(cursorH, cursorM));
    cursorM += duration;
    if (cursorM >= 60) {
      cursorH += Math.floor(cursorM / 60);
      cursorM = cursorM % 60;
    }
  }

  const bookedResult = await pool.query(
    `SELECT time_slot FROM appointments
     WHERE appointment_date = $1 AND status != 'cancelled'`,
    [dateStr]
  );
  const bookedSlots = new Set(bookedResult.rows.map((r) => r.time_slot));

  const slotList = slots.map((slot) => ({
    time: slot,
    available: !bookedSlots.has(slot),
  }));

  return { date: dateStr, isWorkingDay: true, slots: slotList };
}

module.exports = { getAvailableSlotsForDate };