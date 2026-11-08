import { badRequest } from './errors.js';

/** Small validation helper that collects field errors before returning 400. */
export class Validator {
  constructor() {
    this.errors = [];
  }

  string(value, field, { min = 1, max = 255, required = true } = {}) {
    if (value === undefined || value === null || String(value).trim() === '') {
      if (required) this.errors.push({ field, message: `${field} is required` });
      return null;
    }
    const text = String(value).trim();
    if (text.length < min) this.errors.push({ field, message: `${field} must be at least ${min} characters` });
    if (text.length > max) this.errors.push({ field, message: `${field} must be at most ${max} characters` });
    return text;
  }

  email(value, field = 'email') {
    const text = this.string(value, field, { max: 254 });
    if (!text) return null;
    const normalised = text.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalised)) {
      this.errors.push({ field, message: 'Enter a valid email address' });
      return null;
    }
    return normalised;
  }

  password(value, field = 'password') {
    const text = this.string(value, field, { min: 8, max: 72 });
    if (!text) return null;
    if (!/[A-Za-z]/.test(text) || !/[0-9]/.test(text)) {
      this.errors.push({ field, message: 'Password must contain at least one letter and one number' });
    }
    return text;
  }

  enum(value, field, allowed) {
    if (!allowed.includes(value)) {
      this.errors.push({ field, message: `${field} must be one of: ${allowed.join(', ')}` });
      return null;
    }
    return value;
  }

  number(value, field, { min = -Infinity, max = Infinity, required = true } = {}) {
    if (value === undefined || value === null || value === '') {
      if (required) this.errors.push({ field, message: `${field} is required` });
      return null;
    }
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      this.errors.push({ field, message: `${field} must be a number` });
      return null;
    }
    if (parsed < min || parsed > max) {
      this.errors.push({ field, message: `${field} must be between ${min} and ${max}` });
      return null;
    }
    return parsed;
  }

  latitude(value, field) {
    return this.number(value, field, { min: -90, max: 90 });
  }

  longitude(value, field) {
    return this.number(value, field, { min: -180, max: 180 });
  }

  coordinates(latitude, longitude, prefix = 'pickup') {
    const lat = this.latitude(latitude, `${prefix}_lat`);
    const lng = this.longitude(longitude, `${prefix}_lng`);
    if (lat !== null && lng !== null && lat === 0 && lng === 0) {
      this.errors.push({ field: `${prefix}_lat`, message: 'Coordinates (0, 0) are not a valid trip endpoint' });
    }
    return { latitude: lat, longitude: lng };
  }

  exactly(field, value, expected, message) {
    if (value !== expected) this.errors.push({ field, message });
  }

  custom(condition, field, message) {
    if (!condition) this.errors.push({ field, message });
  }

  throwIfInvalid() {
    if (this.errors.length > 0) {
      throw badRequest('Some fields need attention', this.errors);
    }
  }
}

export function normaliseRegistration(value) {
  return String(value).trim().toUpperCase().replace(/\s+/g, '');
}
