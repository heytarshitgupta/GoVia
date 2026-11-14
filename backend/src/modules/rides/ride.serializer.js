const numeric = (value) => (value === null || value === undefined ? null : Number(value));

export function serializeRide(row) {
  if (!row) return null;
  return {
    rideId: Number(row.ride_id),
    riderId: Number(row.rider_id),
    driverId: row.driver_id ? Number(row.driver_id) : null,
    rider: {
      riderId: Number(row.rider_id),
      name: row.rider_name,
    },
    driver: row.driver_id
      ? {
        driverId: Number(row.driver_id),
        name: row.driver_name,
        vehicle: row.registration_no
          ? { registrationNo: row.registration_no, model: row.vehicle_model }
          : null,
      }
      : null,
    pickup: {
      name: row.pickup_name,
      latitude: numeric(row.pickup_lat),
      longitude: numeric(row.pickup_lng),
    },
    destination: {
      name: row.destination_name,
      latitude: numeric(row.destination_lat),
      longitude: numeric(row.destination_lng),
    },
    distanceKm: numeric(row.estimated_distance_km),
    durationMinutes: numeric(row.estimated_duration_minutes),
    estimatedFare: numeric(row.estimated_fare),
    status: row.status,
    cancellation: row.cancelled_at
      ? { reason: row.cancellation_reason, by: row.cancelled_by ? Number(row.cancelled_by) : null, at: row.cancelled_at }
      : null,
    payment: row.payment_status
      ? {
        status: row.payment_status,
        method: row.payment_method,
        amount: numeric(row.payment_amount),
      }
      : null,
    timestamps: {
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      startedAt: row.started_at,
      completedAt: row.completed_at,
      cancelledAt: row.cancelled_at,
    },
  };
}

export function serializeRideEvent(row) {
  return {
    eventId: Number(row.event_id),
    rideId: Number(row.ride_id),
    status: row.status,
    actorId: row.actor_id ? Number(row.actor_id) : null,
    note: row.note,
    createdAt: row.created_at,
  };
}
