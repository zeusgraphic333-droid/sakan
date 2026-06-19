/* ══════════════════════════════════════════════════════════════
   سكن (Sakan) — Spatial Map Engine
   Google Maps JS API v3 + Advanced Markers + GSAP
   ══════════════════════════════════════════════════════════════ */

import { importLibrary, setOptions } from '@googlemaps/js-api-loader';
import { MarkerClusterer, SuperClusterAlgorithm } from '@googlemaps/markerclusterer';
import gsap from 'gsap';

// ── Configuration ──
const MAP_CONFIG = {
  apiKey: import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '',
  center: { lat: 30.1300, lng: 31.7200 }, // Badr City center
  zoom: 14,
  minZoom: 12,
  maxZoom: 19,
};

// ── University Landmarks ──
const UNIVERSITIES = [
  { name: 'BUC — جامعة بدر', lat: 30.1419, lng: 31.7441, emoji: '🎓' },
  { name: 'ERU — المصرية الروسية', lat: 30.1177, lng: 31.6350, emoji: '🎓' },
];

// ── Map Styles ──
const LIGHT_STYLE = [
  { featureType: 'all', elementType: 'labels.text.fill', stylers: [{ color: '#94a3b8' }] },
  { featureType: 'all', elementType: 'labels.text.stroke', stylers: [{ color: '#fafaf9' }, { weight: 3 }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi.school', stylers: [{ visibility: 'on' }] },
  { featureType: 'poi.school', elementType: 'labels.text.fill', stylers: [{ color: '#1B4F72' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'road', elementType: 'geometry.fill', stylers: [{ color: '#e2e8f0' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#cbd5e1' }, { weight: 0.5 }] },
  { featureType: 'road.highway', elementType: 'geometry.fill', stylers: [{ color: '#d1d5db' }] },
  { featureType: 'road.highway', elementType: 'geometry.stroke', stylers: [{ color: '#9ca3af' }, { weight: 0.5 }] },
  { featureType: 'road', elementType: 'labels', stylers: [{ visibility: 'simplified' }] },
  { featureType: 'water', elementType: 'geometry.fill', stylers: [{ color: '#dbeafe' }] },
  { featureType: 'water', elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { featureType: 'landscape.natural', elementType: 'geometry.fill', stylers: [{ color: '#fafaf9' }] },
  { featureType: 'landscape.man_made', elementType: 'geometry.fill', stylers: [{ color: '#f5f5f4' }] },
  { featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{ color: '#e5e7eb' }, { weight: 1 }] },
  { featureType: 'administrative.land_parcel', stylers: [{ visibility: 'off' }] },
  { featureType: 'administrative.neighborhood', stylers: [{ visibility: 'off' }] },
];

const DARK_STYLE = [
  { featureType: 'all', elementType: 'geometry', stylers: [{ color: '#1a1a2e' }] },
  { featureType: 'all', elementType: 'labels.text.fill', stylers: [{ color: '#64748b' }] },
  { featureType: 'all', elementType: 'labels.text.stroke', stylers: [{ color: '#0f172a' }, { weight: 3 }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi.school', stylers: [{ visibility: 'on' }] },
  { featureType: 'poi.school', elementType: 'labels.text.fill', stylers: [{ color: '#60a5fa' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'road', elementType: 'geometry.fill', stylers: [{ color: '#1e293b' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#334155' }, { weight: 0.3 }] },
  { featureType: 'road.highway', elementType: 'geometry.fill', stylers: [{ color: '#1e293b' }] },
  { featureType: 'road', elementType: 'labels', stylers: [{ visibility: 'simplified' }] },
  { featureType: 'water', elementType: 'geometry.fill', stylers: [{ color: '#0c1a2e' }] },
  { featureType: 'water', elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { featureType: 'landscape.natural', elementType: 'geometry.fill', stylers: [{ color: '#16213e' }] },
  { featureType: 'landscape.man_made', elementType: 'geometry.fill', stylers: [{ color: '#1a1a2e' }] },
  { featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{ color: '#1e293b' }, { weight: 1 }] },
  { featureType: 'administrative.land_parcel', stylers: [{ visibility: 'off' }] },
  { featureType: 'administrative.neighborhood', stylers: [{ visibility: 'off' }] },
];

// ── Module State ──
let map = null;
let markers = [];
let markerElements = {}; // propertyId → DOM element
let clusterer = null;
let activePopupId = null;
let isInitialized = false;
let google = null;

// ── Format Price ──
function formatPrice(price) {
  if (price >= 1000) {
    const k = price / 1000;
    return k % 1 === 0 ? `${k}K` : `${k.toFixed(1)}K`;
  }
  return price.toString();
}

// ── Create Marker DOM Element ──
function createMarkerContent(property) {
  const el = document.createElement('div');
  el.className = 'sakan-marker';
  el.dataset.propertyId = property.id;
  el.innerHTML = `<span class="sakan-marker-price">${formatPrice(property.price)}</span>`;
  
  if (property.badges?.includes('verified')) {
    el.classList.add('verified');
  }
  
  return el;
}

// ── Create Info Popup HTML ──
function createPopupContent(property) {
  return `
    <div class="map-popup-card">
      <div class="map-popup-img" style="background: linear-gradient(135deg, ${property.color}, ${property.color}dd);">
        <span class="map-popup-emoji">${property.emoji}</span>
        ${property.badges?.includes('verified') ? '<span class="map-popup-badge">✅ Verified</span>' : ''}
      </div>
      <div class="map-popup-body">
        <div class="map-popup-type">${property.type}</div>
        <div class="map-popup-title">${property.title}</div>
        <div class="map-popup-meta">
          <span>📍 ${property.location}</span>
          <span>⭐ ${property.rating}</span>
        </div>
        <div class="map-popup-footer">
          <span class="map-popup-price">${property.price.toLocaleString()} <small>جنيه/شهر</small></span>
          <button class="btn btn-accent btn-sm map-popup-book" onclick="showPage('detail')">احجز الآن</button>
        </div>
      </div>
    </div>
  `;
}

// ── Create Cluster Renderer ──
function createClusterRenderer() {
  return {
    render({ count, position }) {
      const el = document.createElement('div');
      el.className = 'sakan-cluster';
      el.textContent = count;
      
      // Size based on count
      const size = Math.min(56, 36 + Math.log2(count) * 6);
      el.style.width = `${size}px`;
      el.style.height = `${size}px`;
      
      return new google.maps.marker.AdvancedMarkerElement({
        position,
        content: el,
        zIndex: 1000 + count,
      });
    },
  };
}

// ── Create University Markers ──
function createUniversityMarkers() {
  UNIVERSITIES.forEach(uni => {
    const el = document.createElement('div');
    el.className = 'sakan-uni-marker';
    el.innerHTML = `${uni.emoji} ${uni.name}`;
    
    new google.maps.marker.AdvancedMarkerElement({
      map,
      position: { lat: uni.lat, lng: uni.lng },
      content: el,
      zIndex: 2000,
    });
  });
}

// ── Initialize Map ──
export async function initMap(containerId, properties, callbacks = {}) {
  if (isInitialized && map) {
    // Map already exists — just make sure it renders properly
    window.google?.maps?.event?.trigger(map, 'resize');
    return;
  }

  // Early check: if API key is missing, show fallback immediately
  if (!MAP_CONFIG.apiKey || MAP_CONFIG.apiKey === 'YOUR_GOOGLE_MAPS_API_KEY') {
    console.warn('⚠️ Google Maps API key not configured. Showing fallback map.');
    showFallbackMap(containerId, properties);
    return;
  }

  // Configure the loader (new functional API)
  setOptions({
    key: MAP_CONFIG.apiKey,
    version: 'weekly',
  });

  try {
    // Load all required libraries using the functional API
    const [mapsLib, markerLib] = await Promise.all([
      importLibrary('maps'),
      importLibrary('marker'),
    ]);
    // Core is loaded automatically with maps, but ensure google global is set
    google = window.google;
    const GoogleMap = mapsLib.Map;

    const container = document.getElementById(containerId);
    if (!container) {
      console.warn('⚠️ Map container not found:', containerId);
      return;
    }
    const isDark = document.documentElement.dataset.theme === 'dark';

    map = new GoogleMap(container, {
      center: MAP_CONFIG.center,
      zoom: MAP_CONFIG.zoom,
      minZoom: MAP_CONFIG.minZoom,
      maxZoom: MAP_CONFIG.maxZoom,
      mapId: 'DEMO_MAP_ID',
      disableDefaultUI: true,
      zoomControl: true,
      zoomControlOptions: {
        position: google.maps.ControlPosition.LEFT_BOTTOM,
      },
      fullscreenControl: false,
      mapTypeControl: false,
      streetViewControl: false,
      gestureHandling: 'greedy',
      clickableIcons: false,
      backgroundColor: isDark ? '#1a1a2e' : '#fafaf9',
    });

    // Create property markers
    createPropertyMarkers(properties, callbacks);

    // Create university markers
    createUniversityMarkers();

    // Viewport sync on idle
    map.addListener('idle', () => {
      const bounds = map.getBounds();
      if (bounds && callbacks.onBoundsChanged) {
        const visibleIds = properties
          .filter(p => bounds.contains(new google.maps.LatLng(p.lat, p.lng)))
          .map(p => p.id);
        callbacks.onBoundsChanged(visibleIds);
      }
    });

    // Close popup on map click
    map.addListener('click', () => {
      closePopup();
    });

    isInitialized = true;
    console.log('🗺️ سكن (Sakan) Map Engine initialized with', properties.length, 'properties');

  } catch (err) {
    console.warn('⚠️ Google Maps failed to load. Using fallback map.', err);
    showFallbackMap(containerId, properties);
  }
}

// ── Create Property Markers ──
function createPropertyMarkers(properties, callbacks) {
  markers = [];
  markerElements = {};

  properties.forEach(property => {
    const content = createMarkerContent(property);
    markerElements[property.id] = content;

    const marker = new google.maps.marker.AdvancedMarkerElement({
      position: { lat: property.lat, lng: property.lng },
      content,
      title: property.title,
    });

    // Click → pan + popup
    marker.addListener('click', () => {
      map.panTo({ lat: property.lat, lng: property.lng });
      map.setZoom(Math.max(map.getZoom(), 16));
      showPopup(property);
      if (callbacks.onMarkerClick) callbacks.onMarkerClick(property.id);
    });

    // Hover effects
    content.addEventListener('mouseenter', () => {
      highlightMarker(property.id);
      if (callbacks.onMarkerHover) callbacks.onMarkerHover(property.id);
    });

    content.addEventListener('mouseleave', () => {
      unhighlightMarker(property.id);
      if (callbacks.onMarkerLeave) callbacks.onMarkerLeave(property.id);
    });

    markers.push(marker);
  });

  // Clustering
  clusterer = new MarkerClusterer({
    map,
    markers,
    algorithm: new SuperClusterAlgorithm({ radius: 80, maxZoom: 16 }),
    renderer: createClusterRenderer(),
  });
}

// ── Show Property Popup ──
function showPopup(property) {
  closePopup();
  activePopupId = property.id;

  const popupEl = document.getElementById('map-info-popup');
  if (!popupEl) return;

  popupEl.innerHTML = createPopupContent(property);
  popupEl.classList.add('active');

  // Position popup near center of map
  gsap.fromTo(popupEl,
    { opacity: 0, y: 20, scale: 0.95 },
    { opacity: 1, y: 0, scale: 1, duration: 0.35, ease: 'back.out(1.7)' }
  );
}

// ── Close Popup ──
function closePopup() {
  const popupEl = document.getElementById('map-info-popup');
  if (popupEl && popupEl.classList.contains('active')) {
    gsap.to(popupEl, {
      opacity: 0, y: 10, duration: 0.2, ease: 'power2.in',
      onComplete: () => {
        popupEl.classList.remove('active');
        popupEl.innerHTML = '';
      },
    });
  }
  activePopupId = null;
}

// ── GSAP Marker Highlight ──
export function highlightMarker(propertyId) {
  const el = markerElements[propertyId];
  if (!el) return;

  el.classList.add('highlighted');
  gsap.to(el, {
    scale: 1.35,
    duration: 0.35,
    ease: 'back.out(1.7)',
  });
}

// ── GSAP Marker Unhighlight ──
export function unhighlightMarker(propertyId) {
  const el = markerElements[propertyId];
  if (!el || propertyId === activePopupId) return;

  el.classList.remove('highlighted');
  gsap.to(el, {
    scale: 1,
    duration: 0.25,
    ease: 'power2.out',
  });
}

// ── Pan to Property ──
export function panToProperty(propertyId, properties) {
  const prop = properties.find(p => p.id === propertyId);
  if (!prop || !map) return;

  map.panTo({ lat: prop.lat, lng: prop.lng });
  map.setZoom(Math.max(map.getZoom(), 16));
  highlightMarker(propertyId);
  showPopup(prop);
}

// ── Update Theme ──
export function updateMapTheme(isDark) {
  // When using mapId, the `styles` property is not supported.
  // Apply a CSS filter for dark mode as a visual approximation.
  const mapContainer = document.getElementById('google-map-container');
  if (mapContainer) {
    if (isDark) {
      mapContainer.style.filter = 'invert(0.9) hue-rotate(180deg) saturate(0.3) brightness(0.8)';
    } else {
      mapContainer.style.filter = 'none';
    }
  }
}

// ── Resize ──
export function resizeMap() {
  if (map && window.google) {
    window.google.maps.event.trigger(map, 'resize');
  }
}

// ── Fallback Map (rich interactive demo) ──
function showFallbackMap(containerId, properties = []) {
  const container = document.getElementById(containerId);
  if (!container) return;

  // Calculate relative positions for properties
  const bounds = {
    minLat: 30.110, maxLat: 30.155,
    minLng: 31.625, maxLng: 31.755,
  };

  function toPercent(lat, lng) {
    const x = ((lng - bounds.minLng) / (bounds.maxLng - bounds.minLng)) * 100;
    const y = ((bounds.maxLat - lat) / (bounds.maxLat - bounds.minLat)) * 100;
    return { x: Math.min(90, Math.max(5, x)), y: Math.min(85, Math.max(8, y)) };
  }

  function formatPrice(price) {
    if (price >= 1000) {
      const k = price / 1000;
      return k % 1 === 0 ? `${k}K` : `${k.toFixed(1)}K`;
    }
    return price.toString();
  }

  // Generate marker HTML
  const markersHtml = properties.slice(0, 12).map(prop => {
    const pos = toPercent(prop.lat, prop.lng);
    return `<div class="sakan-marker fallback-pin" 
                 style="position: absolute; left: ${pos.x}%; top: ${pos.y}%; transform: translate(-50%, -50%);"
                 data-property-id="${prop.id}"
                 onclick="showPage('detail')">
              <span class="sakan-marker-price">${formatPrice(prop.price)}</span>
            </div>`;
  }).join('');

  // University markers
  const bucPos = toPercent(30.1419, 31.7441);
  const eruPos = toPercent(30.1177, 31.6350);

  container.innerHTML = `
    <div class="map-fallback">
      <div class="map-fallback-bg"></div>
      <div class="map-fallback-grid"></div>
      ${markersHtml}
      <div class="sakan-uni-marker fallback-uni" 
           style="position: absolute; left: ${bucPos.x}%; top: ${bucPos.y}%; transform: translate(-50%, -50%); z-index: 10;">
        🎓 BUC — جامعة بدر
      </div>
      <div class="sakan-uni-marker fallback-uni" 
           style="position: absolute; left: ${eruPos.x}%; top: ${eruPos.y}%; transform: translate(-50%, -50%); z-index: 10;">
        🎓 ERU — المصرية الروسية
      </div>
      <div class="map-fallback-banner">
        <span>🗺️</span> أضف مفتاح Google Maps API لتفعيل الخريطة الكاملة
      </div>
    </div>
  `;

  // Add hover interactivity
  container.querySelectorAll('.fallback-pin').forEach(pin => {
    pin.addEventListener('mouseenter', () => {
      gsap.to(pin, { scale: 1.3, duration: 0.3, ease: 'back.out(1.7)' });
      pin.classList.add('highlighted');
    });
    pin.addEventListener('mouseleave', () => {
      gsap.to(pin, { scale: 1, duration: 0.2, ease: 'power2.out' });
      pin.classList.remove('highlighted');
    });
  });
}

// ── Destroy ──
export function destroyMap() {
  if (clusterer) {
    clusterer.clearMarkers();
    clusterer = null;
  }
  markers = [];
  markerElements = {};
  activePopupId = null;
  // Note: map instance is retained for re-use
}

// ── Update Markers (hot-swap for filtered results) ──
export function updateMarkers(filteredProperties, callbacks = {}) {
  if (!map || !google) return;

  // Teardown: remove all existing markers from the clusterer & map
  closePopup();
  if (clusterer) {
    clusterer.clearMarkers();
    clusterer = null;
  }
  markers.forEach(m => { m.map = null; });
  markers = [];
  markerElements = {};

  // Rebuild with filtered set
  createPropertyMarkers(filteredProperties, callbacks);

  // Trigger idle so bounds-changed fires with the new set
  google.maps.event.trigger(map, 'idle');
}
