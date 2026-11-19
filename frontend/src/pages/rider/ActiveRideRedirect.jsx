import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { riderApi } from '../../services/index.js';
import { PageHeader, EmptyState, InlineLoading } from '../../components/ui.jsx';
import Icon from '../../components/Icon.jsx';

export default function ActiveRideRedirect() {
  const [rideId, setRideId] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    riderApi.activeRide()
      .then((response) => {
        if (!cancelled) setRideId(response.data.data.ride?.rideId || null);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, []);

  if (loading) {
    return (
      <>
        <PageHeader eyebrow="Rider workspace" title="Active ride" />
        <div className="card card-body"><InlineLoading label="Checking for an active ride…" /></div>
      </>
    );
  }

  if (rideId) return <Navigate to={`/rider/ride/${rideId}`} replace />;

  return (
    <>
      <PageHeader eyebrow="Rider workspace" title="Active ride" />
      <div className="card">
        <EmptyState
          icon="route"
          title="No active ride right now"
          text="When you book a ride it stays here until it is completed or cancelled."
          action={<Link to="/rider" className="btn"><Icon name="map" size={15} /> Book a ride</Link>}
        />
      </div>
    </>
  );
}
