import { query } from '../../config/db.js';

export async function findVehicleForDriver(driverId) {
  const result = await query(
    'SELECT vehicle_id, driver_id, registration_no, model FROM vehicles WHERE driver_id = $1',
    [driverId],
  );
  return result.rows[0] || null;
}

export async function listVehiclesWithDrivers() {
  const result = await query(
    `SELECT v.vehicle_id, v.driver_id, v.registration_no, v.model, u.name AS driver_name
       FROM vehicles v JOIN users u ON u.user_id = v.driver_id
      ORDER BY u.name`,
  );
  return result.rows;
}
