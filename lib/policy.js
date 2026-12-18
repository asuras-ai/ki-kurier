export function normalizeUsername(value) {
  if (typeof value !== 'string' || !/^[a-z0-9_]{3,24}$/i.test(value.trim())) {
    throw new TypeError('Benutzername: 3-24 Buchstaben, Ziffern oder Unterstriche.');
  }
  return value.trim().toLowerCase();
}

export function normalizeWorkEmail(value) {
  if (typeof value !== 'string' || value.length > 254 || !/^[^@\s]+@carexpert\.de$/i.test(value.trim())) {
    throw new TypeError('Bitte eine E-Mail-Adresse mit @carexpert.de verwenden.');
  }
  return value.trim().toLowerCase();
}

export function validateScore({ drivingMs, collisions }) {
  const totalMs = drivingMs + collisions * 3000;
  if (!Number.isSafeInteger(drivingMs) || drivingMs <= 0 ||
      !Number.isSafeInteger(collisions) || collisions < 0 || totalMs > 86400000) {
    throw new TypeError('Ungueltige Fahrzeit oder Strafzeit.');
  }
  return { drivingMs, collisions, totalMs };
}
