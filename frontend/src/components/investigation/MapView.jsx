import { MapContainer, TileLayer, Marker, Popup } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import L from 'leaflet'
import './MapView.css'

// Fix default icon issue with webpack/vite
delete L.Icon.Default.prototype._getIconUrl
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
})

export default function MapView({ nodes }) {
  // Extract location nodes with lat/lon
  const locations = nodes.filter(n => {
    if (n.node_type !== 'location') return false
    try {
      const meta = typeof n.metadata_json === 'string' ? JSON.parse(n.metadata_json) : (n.metadata_json || {})
      return meta.lat && meta.lon
    } catch {
      return false
    }
  }).map(n => {
    const meta = typeof n.metadata_json === 'string' ? JSON.parse(n.metadata_json) : (n.metadata_json || {})
    return {
      id: n.id,
      label: n.value,
      lat: parseFloat(meta.lat),
      lon: parseFloat(meta.lon),
      ip: meta.query_ip || 'Inconnue'
    }
  })

  // Center on Europe if no locations, else center on first location
  const center = locations.length > 0 ? [locations[0].lat, locations[0].lon] : [46.2276, 2.2137]
  const zoom = locations.length > 0 ? 4 : 2

  if (locations.length === 0) {
    return (
      <div className="map-view-empty">
        <p>Aucune donnée géospatiale trouvée pour cette enquête.</p>
        <p>Les lieux extraits par PII Extractor n'incluent pas encore de coordonnées géographiques.</p>
      </div>
    )
  }

  return (
    <div className="map-view-container">
      <MapContainer center={center} zoom={zoom} scrollWheelZoom={true} style={{ height: '100%', width: '100%' }}>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png"
        />
        {locations.map(loc => (
          <Marker key={loc.id} position={[loc.lat, loc.lon]}>
            <Popup>
              <strong>{loc.label}</strong>
              <br />
              IP source : {loc.ip}
            </Popup>
          </Marker>
        ))}
      </MapContainer>
    </div>
  )
}
