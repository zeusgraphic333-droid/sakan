/* ══════════════════════════════════════════════════════════════
   سكن (Sakan) — Main Application Logic
   Unified Filter Engine + Dual-Sync (DOM ↔ Map)
   Kinetic Engine: Lenis + GSAP ScrollTrigger
   ══════════════════════════════════════════════════════════════ */

import './style.css';
import { initMap, highlightMarker, unhighlightMarker, panToProperty, updateMapTheme, resizeMap, updateMarkers } from './map-engine.js';
import { fetchProperties, fetchBookingsForHost, createProperty, createBooking, updateBookingStatus, fetchPlatformMetrics, fetchEscrowLedger, fetchPendingApprovals, updatePropertyStatus, updateUserKYC, handleEscrowAction } from './db.js';
import { signInWithGoogle as _signInWithGoogle, signOut as _signOut, initAuthListener, getUserDisplayName, getUserAvatar, upgradeToHost, getSession } from './auth.js';
import { supabase } from './supabase.js';
import Lenis from '@studio-freight/lenis';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

document.addEventListener('DOMContentLoaded', () => {
  const hash = window.location.hash;
  if (hash && hash.includes('error_description')) {
    const params = new URLSearchParams(hash.substring(1));
    const errorDesc = params.get('error_description');
    console.error('OAuth Redirect Error:', errorDesc);
    showToast(`❌ خطأ من جوجل: ${errorDesc.replace(/\+/g, ' ')}`, 5000);
    window.history.replaceState(null, '', window.location.pathname);
  }
});

// ── Application State ──
let currentPage = 'landing';
let currentView = 'map';
let isDarkMode = false;

// ── Role State ──
let userRole = localStorage.getItem('sakan-role') || null;  // 'student' | 'host' | null
let isLoggedIn = !!userRole;
let pendingAuthRole = null; // Temp role selected in auth modal before login

// ══════════════════════════════════════════════════════════════
//  FILTER STATE — Reactive singleton
// ══════════════════════════════════════════════════════════════
const FilterState = {
  university: 'BUC',       // 'BUC' | 'ERU' | null (both)
  type: 'الكل',            // 'الكل' | 'فردي' | 'مشترك' | 'شقة' | 'استوديو'
  maxPrice: 10000,
  maxDistance: null,        // null = 'أي مسافة', or Number in km
  gender: 'مختلط',         // 'شباب' | 'بنات' | 'مختلط'
  furnished: 'الكل',       // 'الكل' | 'مفروش' | 'فارغ'
  amenities: [],            // ['wifi','ac','parking','kitchen','washer']
  verifiedOnly: true,
  instantBooking: false,
};

// ══════════════════════════════════════════════════════════════
//  PROPERTY DATA — Loaded async from db.js (Supabase or mock)
// ══════════════════════════════════════════════════════════════
let properties = [];
let dataReady = false;

// Bootstrap: load properties from data layer
const dataLayerReady = (async function initDataLayer() {
  try {
    properties = await fetchProperties();
    dataReady = true;
    console.log(`📦 Loaded ${properties.length} properties from data layer`);
    // If discover page is already visible, re-render with real data
    if (document.getElementById('page-discover')?.classList.contains('active')) {
      renderFilteredResults();
    }
  } catch (err) {
    console.error('❌ Failed to load properties:', err);
    properties = [];
    dataReady = true;
  }
})();

// ══════════════════════════════════════════════════════════════
//  PURE FILTER FUNCTION
// ══════════════════════════════════════════════════════════════
function applyFilters(allProperties, state) {
  return allProperties.filter(p => {
    // 1. University distance filter
    if (state.university === 'BUC' && state.maxDistance != null) {
      if (p.distance_buc > state.maxDistance) return false;
    } else if (state.university === 'ERU' && state.maxDistance != null) {
      if (p.distance_eru > state.maxDistance) return false;
    } else if (state.maxDistance != null) {
      // Both selected — passes if within distance of EITHER
      if (p.distance_buc > state.maxDistance && p.distance_eru > state.maxDistance) return false;
    }

    // 2. Type filter
    if (state.type !== 'الكل') {
      if (p.type !== state.type) return false;
    }

    // 3. Price filter
    if (p.price > state.maxPrice) return false;

    // 4. Gender filter
    if (state.gender !== 'مختلط') {
      // If user picks شباب or بنات, show those + مختلط
      if (p.gender !== state.gender && p.gender !== 'مختلط') return false;
    }

    // 5. Furnished filter
    if (state.furnished === 'مفروش' && !p.isFurnished) return false;
    if (state.furnished === 'فارغ' && p.isFurnished) return false;

    // 6. Amenities filter (must have ALL selected amenities)
    if (state.amenities.length > 0) {
      const hasAll = state.amenities.every(a => p.amenities.includes(a));
      if (!hasAll) return false;
    }

    // 7. Verified only
    if (state.verifiedOnly && !p.badges.includes('verified')) return false;

    return true;
  });
}

// ══════════════════════════════════════════════════════════════
//  MAP CALLBACKS (reusable)
// ══════════════════════════════════════════════════════════════
function getMapCallbacks(filteredProps) {
  return {
    onBoundsChanged: (visibleIds) => {
      updateVisibleResults(visibleIds);
    },
    onMarkerClick: (id) => {
      highlightCardInList(id);
    },
    onMarkerHover: (id) => {
      highlightCardInList(id);
    },
    onMarkerLeave: (id) => {
      unhighlightCardInList(id);
    },
  };
}

// ══════════════════════════════════════════════════════════════
//  DUAL-SYNC RE-RENDER (DOM + Map)
// ══════════════════════════════════════════════════════════════
let lastFilteredProperties = properties; // cache for view switches

let isSkeletonActive = false;

function renderFilteredResults() {
  const grid = document.getElementById('results-grid');
  if (!grid) {
    // Fallback if grid not visible
    const filtered = applyFilters(properties, FilterState);
    lastFilteredProperties = filtered;
    updateMarkers(filtered, getMapCallbacks(filtered));
    const countEl = document.querySelector('.results-count strong');
    if (countEl) countEl.textContent = filtered.length;
    return;
  }

  // Step 1: Show skeleton cards immediately
  isSkeletonActive = true;
  grid.classList.remove('grid-loaded');
  const skeletonCount = 6;
  grid.innerHTML = Array.from({ length: skeletonCount }, () => `
    <div class="skeleton-card">
      <div class="skeleton-img"></div>
      <div class="skeleton-body">
        <div class="skeleton-line"></div>
        <div class="skeleton-line"></div>
        <div class="skeleton-line"></div>
        <div class="skeleton-meta">
          <div class="skeleton-meta-item"></div>
          <div class="skeleton-meta-item"></div>
          <div class="skeleton-meta-item"></div>
          <div class="skeleton-price"></div>
        </div>
      </div>
    </div>
  `).join('');

  // Step 2: After 800ms, swap to real filtered data
  setTimeout(() => {
    const filtered = applyFilters(properties, FilterState);
    lastFilteredProperties = filtered;

    // Render real cards
    populateResults(filtered);
    grid.classList.add('grid-loaded');

    // Update Map markers (hot-swap)
    updateMarkers(filtered, getMapCallbacks(filtered));

    // Update results count
    const resultsCount = document.querySelector('.results-count');
    if (resultsCount) {
      resultsCount.innerHTML = `لقينالك <strong>${filtered.length}</strong> مكان في مدينة بدر`;
    }

    isSkeletonActive = false;

    // Re-init scroll velocity on new cards
    if (typeof initScrollVelocitySkew === 'function') initScrollVelocitySkew();
  }, 800);
}

// ══════════════════════════════════════════════════════════════
//  PAGE NAVIGATION
// ══════════════════════════════════════════════════════════════
window.showPage = function(pageId) {
  // Show loading bar
  const loadBar = document.createElement('div');
  loadBar.className = 'page-loading-bar';
  document.body.appendChild(loadBar);
  setTimeout(() => loadBar.remove(), 650);
  
  // Hide all pages
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  
  // Show target page
  const target = document.getElementById(`page-${pageId}`);
  if (target) {
    target.classList.add('active');
    currentPage = pageId;
  }
  
  // Update nav links (desktop)
  document.querySelectorAll('.nav-link').forEach(link => {
    link.classList.toggle('active', link.dataset.page === pageId);
  });
  
  // Update bottom nav
  document.querySelectorAll('.bottom-nav-item').forEach(item => {
    item.classList.toggle('active', item.dataset.page === pageId);
  });
  
  // Update mobile menu links
  document.querySelectorAll('.mobile-menu-link').forEach(link => {
    link.classList.toggle('active', link.dataset.page === pageId);
  });
  
  // Scroll to top
  window.scrollTo({ top: 0, behavior: 'smooth' });
  
  // ── STRICT ROUTE PROTECTION ──
  if (pageId === 'admin') {
    if (userRole !== 'admin') {
      showToast('⛔ مش مسموح — لازم تكون مدير النظام');
      return;
    }
  }

  if (pageId === 'dashboard') {
    if (!isLoggedIn) {
      showToast('🔒 لازم تسجّل دخول الأول عشان تدخل لوحة التحكم');
      openModal('auth-modal', 'host');
      return;
    }
    if (userRole === 'student') {
      showToast('⛔ ده مكان أصحاب الشقق — هنرجعك للاكتشاف');
      setTimeout(() => showPage('discover'), 50);
      return;
    }
  }

  if (pageId === 'discover') {
    if (userRole === 'host') {
      showToast('📊 إنت مالك — هنوديك للوحة التحكم');
      setTimeout(() => showPage('dashboard'), 50);
      return;
    }
  }

  // If switching to discover, init map and populate results
  if (pageId === 'discover') {
    const filtered = applyFilters(properties, FilterState);
    lastFilteredProperties = filtered;
    populateResults(filtered);
    
    // Small delay to let the DOM render before initializing map
    setTimeout(() => {
      initMap('google-map-container', filtered, getMapCallbacks(filtered));
    }, 100);
  }
  
  // Show/hide mobile booking CTA only on detail page
  const mobileCta = document.querySelector('.mobile-booking-cta');
  if (mobileCta) {
    mobileCta.style.display = pageId === 'detail' ? '' : 'none';
  }

  // Re-sync navigation active states
  renderNavigation();
};

// ══════════════════════════════════════════════════════════════
//  THEME TOGGLE
// ══════════════════════════════════════════════════════════════
window.toggleTheme = function() {
  isDarkMode = !isDarkMode;
  document.documentElement.dataset.theme = isDarkMode ? 'dark' : 'light';
  localStorage.setItem('sakan-theme', isDarkMode ? 'dark' : 'light');
  const btn = document.getElementById('theme-toggle');
  if (btn) btn.textContent = isDarkMode ? '☀️' : '🌙';
  updateMapTheme(isDarkMode);
};

// Load saved theme
(function loadTheme() {
  const saved = localStorage.getItem('sakan-theme');
  if (saved === 'dark') {
    isDarkMode = true;
    document.documentElement.setAttribute('data-theme', 'dark');
    const toggle = document.getElementById('theme-toggle');
    if (toggle) toggle.textContent = '☀️';
  }
})();

// ══════════════════════════════════════════════════════════════
//  MODAL
// ══════════════════════════════════════════════════════════════
window.openModal = function(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) modal.classList.add('active');
  document.body.style.overflow = 'hidden';

  // Reset loading state if auth modal
  if (modalId === 'auth-modal') {
    const btn = document.getElementById('btn-google-signin');
    const loading = document.getElementById('auth-loading');
    if (btn) btn.style.display = 'flex';
    if (loading) loading.style.display = 'none';
  }
};

window.closeModal = function(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) modal.classList.remove('active');
  document.body.style.overflow = '';
};

document.addEventListener('click', (e) => {
  if (e.target.classList.contains('modal-backdrop')) {
    e.target.classList.remove('active');
    document.body.style.overflow = '';
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    document.querySelectorAll('.modal-backdrop.active').forEach(m => {
      m.classList.remove('active');
    });
    document.body.style.overflow = '';
  }
});

// ══════════════════════════════════════════════════════════════
//  FILTER INTERACTIONS — Wired to FilterState
// ══════════════════════════════════════════════════════════════

// ── University Chips ──
function bindUniversityChips() {
  const sidebar = document.getElementById('filter-sidebar');
  if (!sidebar) return;

  // University filter is the first filter-group
  const uniGroup = sidebar.querySelectorAll('.filter-group')[0];
  if (!uniGroup) return;
  const uniChips = uniGroup.querySelectorAll('.filter-chip');

  uniChips.forEach(chip => {
    chip.addEventListener('click', (e) => {
      e.preventDefault();
      // Toggle selection — if chip is already selected, deselect it
      const wasSelected = chip.classList.contains('selected');

      // Deselect all uni chips first
      uniChips.forEach(c => c.classList.remove('selected'));

      if (!wasSelected) {
        chip.classList.add('selected');
        // Determine which uni
        if (chip.textContent.includes('BUC')) {
          FilterState.university = 'BUC';
        } else {
          FilterState.university = 'ERU';
        }
      } else {
        // None selected = both universities
        FilterState.university = null;
      }
      renderFilteredResults();
    });
  });
}

// ── Type Toggle ──
function bindTypeToggle() {
  const sidebar = document.getElementById('filter-sidebar');
  if (!sidebar) return;

  // Room type is the second filter-group
  const typeGroup = sidebar.querySelectorAll('.filter-group')[1];
  if (!typeGroup) return;
  const typeOptions = typeGroup.querySelectorAll('.toggle-option');

  const typeMap = ['الكل', 'فردي', 'مشترك', 'شقة', 'استوديو'];

  typeOptions.forEach((opt, i) => {
    opt.addEventListener('click', (e) => {
      e.preventDefault();
      typeOptions.forEach(o => o.classList.remove('active'));
      opt.classList.add('active');
      FilterState.type = typeMap[i] || 'الكل';
      renderFilteredResults();
    });
  });
}

// ── Budget Slider ──
function bindBudgetSlider() {
  const slider = document.getElementById('budget-slider');
  if (!slider) return;

  slider.addEventListener('input', () => {
    const val = Number(slider.value);
    FilterState.maxPrice = val;
    const display = document.getElementById('budget-display');
    if (display) {
      display.innerHTML = `<strong>${val.toLocaleString()} EGP</strong>`;
    }
    renderFilteredResults();
  });
}

// ── Distance Chips ──
function bindDistanceChips() {
  const sidebar = document.getElementById('filter-sidebar');
  if (!sidebar) return;

  // Distance is the 4th filter-group (index 3)
  const distGroup = sidebar.querySelectorAll('.filter-group')[3];
  if (!distGroup) return;
  const distChips = distGroup.querySelectorAll('.filter-chip');

  const distMap = [1, 2, 5, null]; // km values, null = أي مسافة

  distChips.forEach((chip, i) => {
    chip.addEventListener('click', (e) => {
      e.preventDefault();
      distChips.forEach(c => c.classList.remove('selected'));
      chip.classList.add('selected');
      FilterState.maxDistance = distMap[i];
      renderFilteredResults();
    });
  });
}

// ── Gender Chips ──
function bindGenderChips() {
  const sidebar = document.getElementById('filter-sidebar');
  if (!sidebar) return;

  // Gender is the 5th filter-group (index 4)
  const genderGroup = sidebar.querySelectorAll('.filter-group')[4];
  if (!genderGroup) return;
  const genderChips = genderGroup.querySelectorAll('.filter-chip');

  const genderMap = ['شباب', 'بنات', 'مختلط'];

  genderChips.forEach((chip, i) => {
    chip.addEventListener('click', (e) => {
      e.preventDefault();
      genderChips.forEach(c => c.classList.remove('selected'));
      chip.classList.add('selected');
      FilterState.gender = genderMap[i];
      renderFilteredResults();
    });
  });
}

// ── Furnished Toggle ──
function bindFurnishedToggle() {
  const sidebar = document.getElementById('filter-sidebar');
  if (!sidebar) return;

  // Furnished is the 6th filter-group (index 5)
  const furnGroup = sidebar.querySelectorAll('.filter-group')[5];
  if (!furnGroup) return;
  const furnOptions = furnGroup.querySelectorAll('.toggle-option');

  const furnMap = ['الكل', 'مفروش', 'فارغ'];

  furnOptions.forEach((opt, i) => {
    opt.addEventListener('click', (e) => {
      e.preventDefault();
      furnOptions.forEach(o => o.classList.remove('active'));
      opt.classList.add('active');
      FilterState.furnished = furnMap[i];
      renderFilteredResults();
    });
  });
}

// ── Amenities Chips ──
function bindAmenityChips() {
  const sidebar = document.getElementById('filter-sidebar');
  if (!sidebar) return;

  // Amenities is the 7th filter-group (index 6)
  const amenGroup = sidebar.querySelectorAll('.filter-group')[6];
  if (!amenGroup) return;
  const amenChips = amenGroup.querySelectorAll('.filter-chip');

  const amenMap = ['wifi', 'ac', 'parking', 'kitchen', 'washer'];

  amenChips.forEach((chip, i) => {
    chip.addEventListener('click', (e) => {
      e.preventDefault();
      chip.classList.toggle('selected');

      const amenity = amenMap[i];
      if (chip.classList.contains('selected')) {
        if (!FilterState.amenities.includes(amenity)) {
          FilterState.amenities.push(amenity);
        }
      } else {
        FilterState.amenities = FilterState.amenities.filter(a => a !== amenity);
      }
      renderFilteredResults();
    });
  });
}

// ── Extra Options (Verified / Instant Booking) ──
function bindExtraOptions() {
  const sidebar = document.getElementById('filter-sidebar');
  if (!sidebar) return;

  // Extra options is the 8th filter-group (index 7)
  const extraGroup = sidebar.querySelectorAll('.filter-group')[7];
  if (!extraGroup) return;
  const extraChips = extraGroup.querySelectorAll('.filter-chip');

  extraChips.forEach((chip, i) => {
    chip.addEventListener('click', (e) => {
      e.preventDefault();
      chip.classList.toggle('selected');

      if (i === 0) {
        FilterState.verifiedOnly = chip.classList.contains('selected');
      } else if (i === 1) {
        FilterState.instantBooking = chip.classList.contains('selected');
      }
      renderFilteredResults();
    });
  });
}

// ── Legacy global functions (still called from inline onclick in HTML) ──
window.toggleChip = function(el) {
  // No-op: handled by bound event listeners above
};

window.setToggle = function(el) {
  // No-op: handled by bound event listeners above
};

window.updateBudget = function(value) {
  // No-op: handled by bound slider listener
};

window.resetFilters = function() {
  // Reset state
  FilterState.university = 'BUC';
  FilterState.type = 'الكل';
  FilterState.maxPrice = 10000;
  FilterState.maxDistance = null;
  FilterState.gender = 'مختلط';
  FilterState.furnished = 'الكل';
  FilterState.amenities = [];
  FilterState.verifiedOnly = true;
  FilterState.instantBooking = false;

  // Reset UI
  const sidebar = document.getElementById('filter-sidebar');
  if (!sidebar) return;

  // Reset chips — remove all .selected
  sidebar.querySelectorAll('.filter-chip').forEach(c => c.classList.remove('selected'));

  // Re-select defaults
  const groups = sidebar.querySelectorAll('.filter-group');

  // Uni: select BUC (first chip in group 0)
  const uniChips = groups[0]?.querySelectorAll('.filter-chip');
  if (uniChips?.[0]) uniChips[0].classList.add('selected');

  // Distance: select "أي مسافة" (last chip in group 3)
  const distChips = groups[3]?.querySelectorAll('.filter-chip');
  if (distChips) distChips[distChips.length - 1]?.classList.add('selected');

  // Gender: select مختلط (last chip in group 4)
  const genderChips = groups[4]?.querySelectorAll('.filter-chip');
  if (genderChips) genderChips[genderChips.length - 1]?.classList.add('selected');

  // Verified: select (first chip in group 7)
  const extraChips = groups[7]?.querySelectorAll('.filter-chip');
  if (extraChips?.[0]) extraChips[0].classList.add('selected');

  // Reset toggles to first option
  sidebar.querySelectorAll('.toggle-group').forEach(group => {
    group.querySelectorAll('.toggle-option').forEach((opt, i) => {
      opt.classList.toggle('active', i === 0);
    });
  });

  // Reset slider
  const slider = document.getElementById('budget-slider');
  if (slider) {
    slider.value = 10000;
    const display = document.getElementById('budget-display');
    if (display) display.innerHTML = '<strong>10,000 EGP</strong>';
  }

  renderFilteredResults();
};

window.applyFilters = function() {
  // Filters are already applied reactively on every change.
  // This button just provides visual confirmation.
  const btn = document.querySelector('.discover-sidebar .btn-accent');
  if (!btn) return;
  const original = btn.innerHTML;
  btn.innerHTML = '✅ تم تطبيق الفلاتر!';
  btn.style.background = 'var(--color-success)';
  setTimeout(() => {
    btn.innerHTML = original;
    btn.style.background = '';
  }, 1500);
};

// ══════════════════════════════════════════════════════════════
//  VIEW TOGGLE (Map / List)
// ══════════════════════════════════════════════════════════════
window.setView = function(view) {
  currentView = view;
  const mapView = document.getElementById('view-map');
  const listView = document.getElementById('view-list');
  const mapBtn = document.getElementById('btn-view-map');
  const listBtn = document.getElementById('btn-view-list');
  
  if (view === 'map') {
    mapView.classList.remove('hidden');
    mapView.style.display = '';
    listView.classList.add('hidden');
    mapBtn.classList.add('active');
    listBtn.classList.remove('active');
    resizeMap();
  } else {
    mapView.style.display = 'none';
    listView.classList.remove('hidden');
    listBtn.classList.add('active');
    mapBtn.classList.remove('active');
    populateResults(lastFilteredProperties);
  }
};

// ══════════════════════════════════════════════════════════════
//  MOBILE MENU
// ══════════════════════════════════════════════════════════════
window.toggleMobileMenu = function() {
  const menu = document.getElementById('mobile-menu');
  const hamburger = document.getElementById('hamburger-btn');
  const isOpen = menu.classList.contains('active');
  
  menu.classList.toggle('active');
  hamburger.classList.toggle('active');
  document.body.style.overflow = isOpen ? '' : 'hidden';
};

window.closeMobileMenu = function() {
  const menu = document.getElementById('mobile-menu');
  const hamburger = document.getElementById('hamburger-btn');
  menu.classList.remove('active');
  hamburger.classList.remove('active');
  document.body.style.overflow = '';
};

document.addEventListener('click', (e) => {
  if (e.target.id === 'mobile-menu') {
    closeMobileMenu();
  }
});

// ── Filter Sidebar Toggle (Mobile) ──
window.toggleFilterSidebar = function() {
  const sidebar = document.getElementById('filter-sidebar');
  sidebar.classList.toggle('open');
};

// ══════════════════════════════════════════════════════════════
//  DASHBOARD TAB SWITCHING
// ══════════════════════════════════════════════════════════════
window.setDashTab = function(el, tabId) {
  document.querySelectorAll('.dashboard-nav-item').forEach(item => item.classList.remove('active'));
  el.classList.add('active');
  
  const main = document.querySelector('.dashboard-main');
  const overview = document.getElementById('dash-overview');
  
  if (tabId === 'dash-overview') {
    overview.style.display = '';
  } else {
    overview.style.display = '';
    main.scrollTop = 0;
  }
};

// ══════════════════════════════════════════════════════════════
//  POPULATE RESULTS GRID
// ══════════════════════════════════════════════════════════════
function populateResults(displayProperties = lastFilteredProperties) {
  const grid = document.getElementById('results-grid');
  if (!grid) return;

  grid.innerHTML = displayProperties.map(prop => `
    <div class="card property-card" 
         data-property-id="${prop.id}" 
         onclick="showPage('detail')" 
         onmouseenter="onCardHover(${prop.id})" 
         onmouseleave="onCardLeave(${prop.id})">
      <div class="property-card-img-wrapper">
        <div class="property-card-img" style="background: linear-gradient(135deg, ${prop.color}, ${prop.color}dd); display: flex; align-items: center; justify-content: center; font-size: 3rem;">
          ${prop.emoji}
        </div>
        <div class="property-card-badges">
          ${prop.badges.includes('verified') ? '<span class="badge badge-verified">✅ موثّق</span>' : ''}
          ${prop.badges.includes('superhost') ? '<span class="badge badge-superhost">⭐ Superhost</span>' : ''}
          ${prop.badges.includes('featured') ? '<span class="badge badge-featured">🔥 مميز</span>' : ''}
        </div>
        <button class="property-card-wishlist" onclick="event.stopPropagation(); toggleWishlist(this)">🤍</button>
      </div>
      <div class="property-card-body">
        <div class="property-card-type">${prop.type}</div>
        <div class="property-card-title">${prop.title}</div>
        <div class="property-card-location">📍 ${prop.location}</div>
        <div class="property-card-meta">
          <span class="property-card-meta-item">🏠 ${prop.rooms}</span>
          <span class="property-card-meta-item">📐 ${prop.size}</span>
          <span class="property-card-meta-item">⭐ ${prop.rating} <span class="font-en">(${prop.reviews})</span></span>
          <span class="property-card-price">${prop.price.toLocaleString()} <small>جنيه/شهر</small></span>
        </div>
      </div>
    </div>
  `).join('');
  
  // Update count
  const countEl = document.querySelector('.results-count strong');
  if (countEl) countEl.textContent = displayProperties.length;
}

// ══════════════════════════════════════════════════════════════
//  CARD ↔ MARKER HOVER TELEMETRY
// ══════════════════════════════════════════════════════════════
window.onCardHover = function(propertyId) {
  highlightMarker(propertyId);
};

window.onCardLeave = function(propertyId) {
  unhighlightMarker(propertyId);
};

function highlightCardInList(propertyId) {
  const card = document.querySelector(`[data-property-id="${propertyId}"]`);
  if (card) {
    card.classList.add('card-highlighted');
    card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

function unhighlightCardInList(propertyId) {
  const card = document.querySelector(`[data-property-id="${propertyId}"]`);
  if (card) card.classList.remove('card-highlighted');
}

function updateVisibleResults(visibleIds) {
  const cards = document.querySelectorAll('.property-card[data-property-id]');
  cards.forEach(card => {
    const id = parseInt(card.dataset.propertyId);
    if (visibleIds.includes(id)) {
      card.style.display = '';
      card.style.opacity = '1';
    } else {
      card.style.opacity = '0.35';
    }
  });
  
  // Update visible count
  const countEl = document.querySelector('.results-count strong');
  if (countEl) countEl.textContent = visibleIds.length;
}

// ── Wishlist Toggle ──
window.toggleWishlist = function(btn) {
  btn.classList.toggle('saved');
  btn.textContent = btn.classList.contains('saved') ? '❤️' : '🤍';
};

// ══════════════════════════════════════════════════════════════
//  NAVBAR SCROLL EFFECT
// ══════════════════════════════════════════════════════════════
let lastScroll = 0;
window.addEventListener('scroll', () => {
  const nav = document.getElementById('main-nav');
  const scrollY = window.scrollY;
  
  if (scrollY > 10) {
    nav.style.boxShadow = 'var(--shadow-sm)';
  } else {
    nav.style.boxShadow = 'none';
  }
  
  lastScroll = scrollY;
});

// ══════════════════════════════════════════════════════════════
//  SCROLL ANIMATIONS
// ══════════════════════════════════════════════════════════════
const observerOptions = {
  threshold: 0.15,
  rootMargin: '0px 0px -50px 0px'
};

const observer = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      entry.target.style.opacity = '1';
      entry.target.style.transform = 'translateY(0)';
      observer.unobserve(entry.target);
    }
  });
}, observerOptions);

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.feature-card, .trust-step, .stat-card').forEach(el => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(20px)';
    el.style.transition = 'opacity 0.5s ease, transform 0.5s ease';
    observer.observe(el);
  });
  
  document.querySelectorAll('.features-grid .feature-card').forEach((card, i) => {
    card.style.transitionDelay = `${i * 80}ms`;
  });
  
  document.querySelectorAll('.trust-steps .trust-step').forEach((step, i) => {
    step.style.transitionDelay = `${i * 120}ms`;
  });
  
  document.querySelectorAll('.stats-grid .stat-card').forEach((card, i) => {
    card.style.transitionDelay = `${i * 80}ms`;
  });

  // ── BIND ALL FILTER LISTENERS ──
  bindUniversityChips();
  bindTypeToggle();
  bindBudgetSlider();
  bindDistanceChips();
  bindGenderChips();
  bindFurnishedToggle();
  bindAmenityChips();
  bindExtraOptions();
});

// ══════════════════════════════════════════════════════════════
//  ANIMATED HERO COUNTERS
// ══════════════════════════════════════════════════════════════
function animateCounters() {
  const counters = document.querySelectorAll('.hero-stat-number');
  counters.forEach(counter => {
    const target = counter.textContent;
    const isDecimal = target.includes('.');
    const hasPlus = target.includes('+');
    const cleanTarget = parseFloat(target.replace(/[+,]/g, ''));
    
    if (isNaN(cleanTarget)) return;
    
    let current = 0;
    const increment = cleanTarget / 60;
    const suffix = hasPlus ? '+' : '';
    
    const timer = setInterval(() => {
      current += increment;
      if (current >= cleanTarget) {
        current = cleanTarget;
        clearInterval(timer);
      }
      
      if (isDecimal) {
        counter.textContent = current.toFixed(1) + suffix;
      } else {
        counter.textContent = Math.floor(current).toLocaleString() + suffix;
      }
    }, 20);
  });
}

const heroObserver = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      animateCounters();
      heroObserver.unobserve(entry.target);
    }
  });
}, { threshold: 0.3 });

const heroStats = document.querySelector('.hero-stats');
if (heroStats) heroObserver.observe(heroStats);

// ── Map pin click → detail page (for fallback map only) ──
document.querySelectorAll('.map-pin').forEach(pin => {
  pin.addEventListener('click', () => {
    showPage('detail');
  });
});

console.log('🏠 سكن (Sakan) v8.0 — Commercial Release');
console.log('✨ Designed & Developed by Khalid Mohamed');
console.log('🔐 Dynamic Nav + GSAP ScrollTrigger + Lenis Smooth Scroll');

// ══════════════════════════════════════════════════════════════
//  CINEMATIC PRELOADER — Awwwards Master Timeline
// ══════════════════════════════════════════════════════════════
(function initPreloader() {
  const preloader = document.getElementById('sakan-preloader');
  if (!preloader) return;

  const blinds = preloader.querySelectorAll('.preloader-blind');
  const counterLayer = preloader.querySelector('.preloader-counter-layer');
  const counter = preloader.querySelector('.loader-count');
  const brandLayer = preloader.querySelector('.preloader-brand-layer');
  const logo = preloader.querySelector('.preloader-logo');
  const credit = preloader.querySelector('.creator-credit');

  if (!blinds.length || !counter || !logo || !credit) return;

  // Lock body scroll during preloader
  document.body.style.overflow = 'hidden';

  const tl = gsap.timeline({
    onComplete: () => {
      preloader.remove();
      document.body.style.overflow = '';
    }
  });

  // Phase 1: Brutalist Counter (0% → 100%)
  const proxy = { val: 0 };
  tl.to(proxy, {
    val: 100,
    duration: 2,
    ease: 'expo.inOut',
    onUpdate: () => {
      counter.textContent = Math.floor(proxy.val) + '%';
    }
  })

  // Counter layer fades out entirely
  .to(counterLayer, {
    opacity: 0,
    y: -30,
    duration: 0.5,
    ease: 'power2.in',
  })

  // Phase 2: Logo Reveal — opacity + scale
  .to(logo, {
    opacity: 1,
    scale: 1,
    duration: 1.5,
    ease: 'expo.out',
  }, '-=0.2')

  // Phase 3: Kinetic Typography — credit slides up from behind mask
  .to(credit, {
    y: '0%',
    duration: 0.7,
    ease: 'power3.out',
  }, '-=0.6')

  // Phase 4: The Hold — client MUST see logo + credit clearly
  .to({}, { duration: 1.5 })

  // Phase 5: Brand fades out, then staggered blinds exit
  .to(brandLayer, {
    opacity: 0,
    duration: 0.5,
    ease: 'power2.in',
  })
  .to(blinds, {
    yPercent: -100,
    duration: 1,
    ease: 'power4.inOut',
    stagger: 0.12,
  }, '-=0.3');
})();

// ══════════════════════════════════════════════════════════════
//  KINETIC ENGINE — Lenis + GSAP ScrollTrigger
// ══════════════════════════════════════════════════════════════

// Register GSAP plugins
gsap.registerPlugin(ScrollTrigger);

// ── Lenis Smooth Scroll ──
const lenis = new Lenis({
  duration: 1.2,
  easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
  direction: 'vertical',
  gestureDirection: 'vertical',
  smooth: true,
  smoothTouch: false,
  touchMultiplier: 2,
});

// Sync Lenis with GSAP ScrollTrigger
lenis.on('scroll', ScrollTrigger.update);

gsap.ticker.add((time) => {
  lenis.raf(time * 1000);
});
gsap.ticker.lagSmoothing(0);

// ── GSAP ScrollTrigger Reveals ──
function initScrollRevealAnimations() {
  // Staggered reveal for feature cards
  gsap.utils.toArray('.feature-card.gsap-reveal').forEach((card, i) => {
    gsap.to(card, {
      opacity: 1,
      y: 0,
      duration: 0.8,
      delay: i * 0.1,
      ease: 'power3.out',
      scrollTrigger: {
        trigger: card,
        start: 'top 85%',
        toggleActions: 'play none none none',
      }
    });
  });

  // Staggered reveal for trust steps
  gsap.utils.toArray('.trust-step.gsap-reveal').forEach((step, i) => {
    gsap.to(step, {
      opacity: 1,
      y: 0,
      duration: 0.8,
      delay: i * 0.12,
      ease: 'power3.out',
      scrollTrigger: {
        trigger: step,
        start: 'top 85%',
        toggleActions: 'play none none none',
      }
    });
  });

  // Section headers reveal
  gsap.utils.toArray('.section-header.gsap-reveal').forEach(header => {
    gsap.to(header, {
      opacity: 1,
      y: 0,
      duration: 0.9,
      ease: 'power3.out',
      scrollTrigger: {
        trigger: header,
        start: 'top 88%',
        toggleActions: 'play none none none',
      }
    });
  });

  // Hero paragraph + stats
  gsap.utils.toArray('.hero-text .gsap-reveal').forEach((el, i) => {
    gsap.to(el, {
      opacity: 1,
      y: 0,
      duration: 0.8,
      delay: 0.3 + (i * 0.15),
      ease: 'power3.out'
    });
  });
}

// Init animations on page load
initScrollRevealAnimations();

// ── Magnetic Button Effect ──
function initMagneticButtons() {
  const magneticBtns = document.querySelectorAll('.btn-accent.btn-lg, .btn-primary.btn-lg');
  
  magneticBtns.forEach(btn => {
    btn.addEventListener('mousemove', (e) => {
      const rect = btn.getBoundingClientRect();
      const x = e.clientX - rect.left - rect.width / 2;
      const y = e.clientY - rect.top - rect.height / 2;
      
      gsap.to(btn, {
        x: x * 0.3,
        y: y * 0.3,
        duration: 0.3,
        ease: 'power2.out'
      });
    });
    
    btn.addEventListener('mouseleave', () => {
      gsap.to(btn, {
        x: 0,
        y: 0,
        duration: 0.5,
        ease: 'elastic.out(1, 0.4)'
      });
    });
  });
}

initMagneticButtons();

// ══════════════════════════════════════════════════════════════
//  SMART GSAP CURSOR — Dot + Glassmorphic "عرض" Expand
// ══════════════════════════════════════════════════════════════
(function initSmartCursor() {
  const cursor = document.getElementById('sakan-cursor');
  if (!cursor) return;

  // Only enable on devices with fine pointer (not touch)
  if (window.matchMedia('(hover: none) and (pointer: coarse)').matches) return;

  let mouseX = 0, mouseY = 0;
  let cursorX = 0, cursorY = 0;

  // Track mouse position
  document.addEventListener('mousemove', (e) => {
    mouseX = e.clientX;
    mouseY = e.clientY;
  });

  // GSAP ticker for smooth cursor interpolation
  gsap.ticker.add(() => {
    const dt = 1.0 - Math.pow(0.15, gsap.ticker.deltaRatio());
    cursorX += (mouseX - cursorX) * dt;
    cursorY += (mouseY - cursorY) * dt;
    gsap.set(cursor, { x: cursorX, y: cursorY });
  });

  // Expand cursor on property cards and gallery images
  function bindCursorTargets() {
    const targets = document.querySelectorAll('.property-card, .detail-gallery-main, .detail-gallery-thumb');
    targets.forEach(el => {
      el.addEventListener('mouseenter', () => {
        cursor.classList.add('cursor-expand');
      });
      el.addEventListener('mouseleave', () => {
        cursor.classList.remove('cursor-expand');
      });
    });
  }

  // Initial bind
  bindCursorTargets();

  // Re-bind when results grid updates (MutationObserver)
  const grid = document.getElementById('results-grid');
  if (grid) {
    const gridObserver = new MutationObserver(() => {
      bindCursorTargets();
    });
    gridObserver.observe(grid, { childList: true });
  }

  // Hide cursor when mouse leaves window
  document.addEventListener('mouseleave', () => {
    gsap.to(cursor, { opacity: 0, duration: 0.2 });
  });
  document.addEventListener('mouseenter', () => {
    gsap.to(cursor, { opacity: 1, duration: 0.2 });
  });
})();

// ══════════════════════════════════════════════════════════════
//  AMBIENT MESH GRADIENT ORBS — Slow GSAP Float
// ══════════════════════════════════════════════════════════════
(function initMeshOrbs() {
  const orbs = document.querySelectorAll('.hero-mesh-orb');
  if (!orbs.length) return;

  // Fade in the orbs
  gsap.to(orbs, {
    opacity: 1,
    duration: 2.5,
    ease: 'power2.out',
    stagger: 0.4,
    delay: 0.5,
  });

  // Each orb drifts independently
  orbs.forEach((orb, i) => {
    const xRange = 40 + i * 15;
    const yRange = 30 + i * 10;
    const duration = 18 + i * 4;

    gsap.to(orb, {
      x: `random(-${xRange}, ${xRange})`,
      y: `random(-${yRange}, ${yRange})`,
      scale: `random(0.95, 1.08)`,
      duration: duration,
      ease: 'sine.inOut',
      repeat: -1,
      yoyo: true,
      repeatRefresh: true,
      delay: i * 2,
    });
  });
})();

// ══════════════════════════════════════════════════════════════
//  SCROLL VELOCITY SKEW — Premium Card Physics
// ══════════════════════════════════════════════════════════════
let scrollVelocityST = null;

function initScrollVelocitySkew() {
  // Kill previous ScrollTrigger instances for skew
  if (scrollVelocityST) {
    scrollVelocityST.kill();
    scrollVelocityST = null;
  }

  const cards = gsap.utils.toArray('#results-grid .property-card');
  if (!cards.length) return;

  let skewSetter = gsap.quickSetter(cards, 'skewY', 'deg');
  let proxy = { skew: 0 };
  let clamp = gsap.utils.clamp(-3, 3); // subtle, max 3 degrees

  scrollVelocityST = ScrollTrigger.create({
    onUpdate: (self) => {
      const skewAmount = clamp(self.getVelocity() / -400);

      // Only update if difference is meaningful
      if (Math.abs(skewAmount - proxy.skew) > 0.1) {
        proxy.skew = skewAmount;
        gsap.to(proxy, {
          skew: 0,
          duration: 0.8,
          ease: 'power3',
          overwrite: true,
          onUpdate: () => skewSetter(proxy.skew),
        });
        skewSetter(skewAmount);
      }
    }
  });

  // Ensure cards reset to 0 skew on initial load
  gsap.set(cards, { skewY: 0, transformOrigin: 'center center', force3D: true });
}

// Init scroll velocity on load (will also be called after filter updates)
initScrollVelocitySkew();

// ── Nav background opacity on scroll ──
const mainNav = document.getElementById('main-nav');
lenis.on('scroll', ({ scroll }) => {
  if (mainNav) {
    if (scroll > 80) {
      mainNav.style.boxShadow = 'var(--shadow-md)';
    } else {
      mainNav.style.boxShadow = 'none';
    }
  }
});

// ══════════════════════════════════════════════════════════════
//  ROLE-BASED DYNAMIC NAVIGATION ENGINE
// ══════════════════════════════════════════════════════════════

// Navigation blueprints per role
const NAV_CONFIGS = {
  guest: {
    desktop: [
      { label: 'الرئيسية', page: 'landing', icon: '🏠' },
      { label: 'إزاي بيشتغل', page: 'landing', icon: 'ℹ️', scrollTo: '.how-it-works' }
    ],
    mobile: [
      { label: '🏠 الرئيسية', page: 'landing' },
      { label: 'ℹ️ إزاي بيشتغل', page: 'landing', scrollTo: '.how-it-works' }
    ],
    bottom: [
      { label: 'الرئيسية', icon: '🏠', page: 'landing' },
      { label: 'اكتشف', icon: '🔍', page: 'discover' },
      { label: 'حسابي', icon: '👤', action: 'auth' }
    ]
  },
  student: {
    desktop: [
      { label: 'الرئيسية', page: 'landing', icon: '🏠' },
      { label: 'اكتشف السكن', page: 'discover', icon: '🔍' },
      { label: 'حجوزاتي', page: 'detail', icon: '📋' }
    ],
    mobile: [
      { label: '🏠 الرئيسية', page: 'landing' },
      { label: '🔍 اكتشف السكن', page: 'discover' },
      { label: '📋 حجوزاتي', page: 'detail' },
      { label: '👤 حسابي', page: 'landing', action: 'profile' }
    ],
    bottom: [
      { label: 'الرئيسية', icon: '🏠', page: 'landing' },
      { label: 'اكتشف', icon: '🔍', page: 'discover' },
      { label: 'حجوزاتي', icon: '📋', page: 'detail' },
      { label: 'حسابي', icon: '👤', action: 'profile' }
    ]
  },
  host: {
    desktop: [
      { label: 'لوحة التحكم', page: 'dashboard', icon: '📊' },
      { label: 'عقاراتي', page: 'dashboard', icon: '🏠', dashTab: 'dash-listings' },
      { label: 'التقويم', page: 'dashboard', icon: '📅', dashTab: 'dash-calendar' },
      { label: 'المالية', page: 'dashboard', icon: '💰', dashTab: 'dash-earnings' }
    ],
    mobile: [
      { label: '📊 لوحة التحكم', page: 'dashboard' },
      { label: '🏠 عقاراتي', page: 'dashboard', dashTab: 'dash-listings' },
      { label: '📅 التقويم', page: 'dashboard', dashTab: 'dash-calendar' },
      { label: '💰 المالية', page: 'dashboard', dashTab: 'dash-earnings' },
      { label: '👤 حسابي', page: 'dashboard', action: 'profile' }
    ],
    bottom: [
      { label: 'التحكم', icon: '📊', page: 'dashboard' },
      { label: 'عقاراتي', icon: '🏠', page: 'dashboard', dashTab: 'dash-listings' },
      { label: 'التقويم', icon: '📅', page: 'dashboard', dashTab: 'dash-calendar' },
      { label: 'حسابي', icon: '👤', action: 'profile' }
    ]
  },
  admin: {
    desktop: [
      { label: 'لوحة الإدارة', page: 'admin', icon: '🛡️' },
      { label: 'الموافقات', page: 'admin', icon: '✅', adminTab: 'admin-approvals' },
      { label: 'الحسابات', page: 'admin', icon: '💰', adminTab: 'admin-ledger' },
      { label: 'المستخدمين', page: 'admin', icon: '👥', adminTab: 'admin-users' }
    ],
    mobile: [
      { label: '🛡️ لوحة الإدارة', page: 'admin' },
      { label: '✅ الموافقات', page: 'admin', adminTab: 'admin-approvals' },
      { label: '💰 الحسابات', page: 'admin', adminTab: 'admin-ledger' },
      { label: '👥 المستخدمين', page: 'admin', adminTab: 'admin-users' }
    ],
    bottom: [
      { label: 'الإدارة', icon: '🛡️', page: 'admin' },
      { label: 'الموافقات', icon: '✅', page: 'admin', adminTab: 'admin-approvals' },
      { label: 'الحسابات', icon: '💰', page: 'admin', adminTab: 'admin-ledger' },
      { label: 'حسابي', icon: '👤', action: 'profile' }
    ]
  }
};

function getEffectiveRole() {
  if (!isLoggedIn || !userRole) return 'guest';
  return userRole; // 'student' | 'host' | 'admin'
}

function renderNavigation() {
  const role = getEffectiveRole();
  const config = NAV_CONFIGS[role];
  const body = document.body;

  // ── Clear all role classes ──
  body.classList.remove('logged-in', 'role-student', 'role-host', 'role-guest', 'role-admin');
  body.classList.add(`role-${role}`);
  if (isLoggedIn) body.classList.add('logged-in');

  // ══ 1. DESKTOP NAV LINKS ══
  const navLinks = document.getElementById('nav-links');
  if (navLinks) {
    navLinks.innerHTML = '';
    config.desktop.forEach(item => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.className = 'nav-link';
      btn.dataset.page = item.page;
      btn.textContent = item.label;
      if (item.page === currentPage) btn.classList.add('active');
      btn.addEventListener('click', () => {
        if (item.dashTab) {
          showPage(item.page);
          setTimeout(() => {
            const tabBtn = document.querySelector(`[onclick*="${item.dashTab}"]`);
            if (tabBtn) tabBtn.click();
          }, 50);
        } else if (item.adminTab) {
          showPage(item.page);
          setTimeout(() => {
            const tabBtn = document.querySelector(`[onclick*="${item.adminTab}"]`);
            if (tabBtn) tabBtn.click();
          }, 50);
        } else if (item.scrollTo) {
          showPage(item.page);
          setTimeout(() => {
            const el = document.querySelector(item.scrollTo);
            if (el) el.scrollIntoView({ behavior: 'smooth' });
          }, 200);
        } else {
          showPage(item.page);
        }
      });
      li.appendChild(btn);
      navLinks.appendChild(li);
    });

    // ── "أضف عقارك" button for logged-in students ──
    if (role === 'student') {
      const upgradeLi = document.createElement('li');
      const upgradeBtn = document.createElement('button');
      upgradeBtn.className = 'nav-host-upgrade-btn';
      upgradeBtn.innerHTML = '🏠 أضف عقارك';
      upgradeBtn.addEventListener('click', () => showRoleUpgrade());
      upgradeLi.appendChild(upgradeBtn);
      navLinks.appendChild(upgradeLi);
    }
  }

  // ══ 2. MOBILE MENU ══
  const mobileMenu = document.getElementById('mobile-menu-links');
  if (mobileMenu) {
    mobileMenu.innerHTML = '';
    config.mobile.forEach(item => {
      const btn = document.createElement('button');
      btn.className = 'mobile-menu-link';
      btn.dataset.page = item.page;
      btn.textContent = item.label;
      if (item.page === currentPage) btn.classList.add('active');
      btn.addEventListener('click', () => {
        if (item.action === 'profile') {
          toggleProfileDropdown();
        } else if (item.dashTab) {
          showPage(item.page);
          setTimeout(() => {
            const tabBtn = document.querySelector(`[onclick*="${item.dashTab}"]`);
            if (tabBtn) tabBtn.click();
          }, 50);
        } else {
          showPage(item.page);
        }
        closeMobileMenu();
      });
      mobileMenu.appendChild(btn);
    });

    // Auth buttons for guests
    if (role === 'guest') {
      const divider = document.createElement('div');
      divider.className = 'mobile-menu-divider';
      mobileMenu.appendChild(divider);

      const signupBtn = document.createElement('button');
      signupBtn.className = 'btn btn-accent w-full';
      signupBtn.textContent = 'اعمل حساب ببلاش';
      signupBtn.addEventListener('click', () => { openModal('auth-modal'); closeMobileMenu(); });
      mobileMenu.appendChild(signupBtn);

      const loginBtn = document.createElement('button');
      loginBtn.className = 'btn btn-outline w-full';
      loginBtn.textContent = 'ادخل حسابك';
      loginBtn.addEventListener('click', () => { openModal('auth-modal'); closeMobileMenu(); });
      mobileMenu.appendChild(loginBtn);
    } else {
      // Logged-in mobile menu footer
      const divider = document.createElement('div');
      divider.className = 'mobile-menu-divider';
      mobileMenu.appendChild(divider);

      const switchBtn = document.createElement('button');
      switchBtn.className = 'btn btn-outline w-full';
      switchBtn.textContent = '🔄 تبديل الحساب';
      switchBtn.addEventListener('click', () => { switchRole(); closeMobileMenu(); });
      mobileMenu.appendChild(switchBtn);

      const logoutBtn = document.createElement('button');
      logoutBtn.className = 'btn btn-ghost w-full';
      logoutBtn.textContent = '🚪 تسجيل الخروج';
      logoutBtn.addEventListener('click', () => { logout(); closeMobileMenu(); });
      mobileMenu.appendChild(logoutBtn);
    }
  }

  // ══ 3. BOTTOM NAV ══
  const bottomNav = document.getElementById('bottom-nav');
  if (bottomNav) {
    bottomNav.innerHTML = '';
    config.bottom.forEach(item => {
      const btn = document.createElement('button');
      btn.className = 'bottom-nav-item';
      if (item.page) btn.dataset.page = item.page;
      if (item.page === currentPage) btn.classList.add('active');
      btn.innerHTML = `
        <span class="bottom-nav-icon">${item.icon}</span>
        <span class="bottom-nav-label">${item.label}</span>
      `;
      btn.addEventListener('click', () => {
        if (item.action === 'auth') {
          openModal('auth-modal');
        } else if (item.action === 'profile') {
          toggleProfileDropdown();
        } else if (item.dashTab) {
          showPage(item.page);
          setTimeout(() => {
            const tabBtn = document.querySelector(`[onclick*="${item.dashTab}"]`);
            if (tabBtn) tabBtn.click();
          }, 50);
        } else {
          showPage(item.page);
        }
      });
      bottomNav.appendChild(btn);
    });
  }

  // ══ 4. UPDATE USER AVATAR & DROPDOWN ══
  const avatar = document.getElementById('nav-user-avatar');
  const roleLabel = document.getElementById('nav-user-role-label');
  const dropdownAvatar = document.getElementById('dropdown-avatar');
  const dropdownRoleLabel = document.getElementById('dropdown-role-label');
  const switchRoleBtn = document.getElementById('btn-switch-role');

  if (isLoggedIn && userRole) {
    if (avatar) {
      avatar.className = `nav-user-avatar nav-user-avatar--${userRole}`;
      avatar.textContent = 'خ';
    }
    if (dropdownAvatar) {
      dropdownAvatar.className = `nav-user-avatar nav-user-avatar--${userRole}`;
      dropdownAvatar.textContent = 'خ';
    }
    const roleText = userRole === 'student' ? 'طالب' : userRole === 'admin' ? 'مدير' : 'مالك';
    if (roleLabel) roleLabel.textContent = roleText;
    if (dropdownRoleLabel) dropdownRoleLabel.textContent = roleText;
    if (switchRoleBtn) {
      const switchTo = userRole === 'student' ? 'مالك' : 'طالب';
      switchRoleBtn.innerHTML = `<span>🔄</span> بدّل لـ ${switchTo}`;
      if (userRole === 'admin') switchRoleBtn.style.display = 'none';
      else switchRoleBtn.style.display = '';
    }
  }
}

function setUserRole(role) {
  userRole = role;
  isLoggedIn = true;
  localStorage.setItem('sakan-role', role);
  renderNavigation();
}

window.logout = async function() {
  await _signOut();
  authUser = null;
  userRole = null;
  isLoggedIn = false;
  localStorage.removeItem('sakan-role');
  closeProfileDropdown();
  renderNavigation();
  showPage('landing');
  showToast('👋 تم تسجيل الخروج بنجاح');
};

window.switchRole = function() {
  const newRole = userRole === 'student' ? 'host' : 'student';
  closeProfileDropdown();
  setUserRole(newRole);
  
  if (newRole === 'student') {
    showPage('discover');
    showToast('🎓 تم التبديل لحساب الطالب');
  } else {
    showPage('dashboard');
    showToast('🏠 تم التبديل لحساب المالك');
  }
};

// ── Profile dropdown toggle ──
window.toggleProfileDropdown = function() {
  const wrap = document.getElementById('nav-user-dropdown-wrap');
  if (wrap) wrap.classList.toggle('dropdown-open');
};

function closeProfileDropdown() {
  const wrap = document.getElementById('nav-user-dropdown-wrap');
  if (wrap) wrap.classList.remove('dropdown-open');
}

// Close dropdown on click outside
document.addEventListener('click', (e) => {
  const wrap = document.getElementById('nav-user-dropdown-wrap');
  if (wrap && !wrap.contains(e.target)) {
    wrap.classList.remove('dropdown-open');
  }
});

// Initial render
renderNavigation();

// ══════════════════════════════════════════════════════════════
//  AUTH — 1-Click Google OAuth + Role Upgrade
// ══════════════════════════════════════════════════════════════

// Track Supabase auth user for role upgrade
let authUser = null;

window.signInWithGoogle = async function() {
  const btn = document.getElementById('btn-google-signin');
  const loading = document.getElementById('auth-loading');

  try {
    // Show loading state
    if (btn) btn.style.display = 'none';
    if (loading) loading.style.display = 'flex';

    // ALWAYS triggers real Google OAuth — browser will redirect
    await _signInWithGoogle();
    // If we reach here, redirect is happening — page will navigate away
  } catch (err) {
    console.error('Auth error:', err);
    if (btn) btn.style.display = 'flex';
    if (loading) loading.style.display = 'none';
    showToast('❌ حصل خطأ في تسجيل الدخول — حاول تاني');
  }
};

// ── Bulletproof Logout ──
window.logout = async function() {
  try {
    // Attempt to notify server, but don't crash if it fails
    await supabase.auth.signOut();
  } catch (err) {
    console.warn('Supabase signout failed, forcing local cleanup:', err);
  }
  
  // Force clear all Supabase and custom keys
  Object.keys(localStorage).forEach(key => {
    if (key.startsWith('sb-') || key === 'sakan-role') {
      localStorage.removeItem(key);
    }
  });
  
  // 2. Hard redirect to flush memory and reset UI
  window.location.replace('/'); 
};

// Handle auth state changes from Supabase (after redirect)
initAuthListener(async ({ event, session, user, role }) => {
  if (event === 'SIGNED_IN' && user) {
    authUser = user;
    const displayName = getUserDisplayName(user);
    const avatarUrl = getUserAvatar(user);

    closeModal('auth-modal');

    // Check if new/incomplete user by querying public.users
    const { data: userRecord, error: userError } = await supabase
      .from('users')
      .select('role, phone')
      .eq('id', user.id)
      .single();

    let dbRole = userRecord?.role || role;
    let dbPhone = userRecord?.phone;

    if (!dbRole || !dbPhone) {
      // Show onboarding modal
      const modal = document.getElementById('onboarding-modal');
      if (modal) {
        modal.style.display = 'flex';
        modal.style.alignItems = 'center';
        modal.style.justifyContent = 'center';
        gsap.to(modal, { opacity: 1, duration: 0.4, ease: 'power2.out' });
      }
      return; // Wait for submitOnboarding to finish the flow
    }

    // Set role from database
    setUserRole(dbRole);

    // Update name in DOM
    const nameEls = [document.getElementById('nav-user-name-display'), document.getElementById('dropdown-name-display')];
    nameEls.forEach(el => {
      if (el) el.textContent = displayName;
    });

    // Update avatar if available, otherwise set first letter
    const avatarEls = document.querySelectorAll('.nav-user-avatar');
    if (avatarUrl) {
      avatarEls.forEach(el => {
        el.style.backgroundImage = `url(${avatarUrl})`;
        el.style.backgroundSize = 'cover';
        el.textContent = '';
      });
    } else {
      const initial = displayName ? displayName.charAt(0) : 'م';
      avatarEls.forEach(el => {
        el.style.backgroundImage = 'none';
        el.textContent = initial;
      });
    }

    // Show welcome toast
    if (dbRole === 'host') {
      showToast(`🏠 أهلاً ${displayName}! يلا نشوف حجوزاتك`);
      showPage('dashboard');
    } else if (dbRole === 'admin') {
      showToast(`🛡️ أهلاً ${displayName}!`);
      showPage('admin');
    } else {
      showToast(`🎓 أهلاً ${displayName}! دوّر على سكنك`);
      showPage('discover');
    }
  }

  if (event === 'SIGNED_OUT') {
    authUser = null;
    userRole = null;
    isLoggedIn = false;
    localStorage.removeItem('sakan-role');
    renderNavigation();
    showPage('landing');
    showToast('👋 تم تسجيل الخروج');
  }
});

// ── Onboarding Submit ──
window.submitOnboarding = async function() {
  const phoneInput = document.getElementById('onboarding-phone');
  const roleChips = document.querySelectorAll('#onboarding-role-chips .wizard-chip');
  const selectedRoleChip = Array.from(roleChips).find(c => c.classList.contains('selected'));
  
  const phone = phoneInput.value.trim();
  const selectedRole = selectedRoleChip ? selectedRoleChip.dataset.value : 'student';

  if (!phone) {
    showToast('⚠️ يرجى إدخال رقم الهاتف');
    return;
  }

  const btn = document.getElementById('btn-onboarding-submit');
  btn.textContent = 'جاري الحفظ...';
  btn.disabled = true;

  try {
    const profileData = {
      id: authUser.id,
      email: authUser.email,
      full_name: authUser.user_metadata?.full_name || authUser.user_metadata?.name || 'مستخدم',
      avatar_url: authUser.user_metadata?.avatar_url || authUser.user_metadata?.picture || null,
      role: selectedRole,
      phone: phone
    };

    const { error } = await supabase
      .from('users')
      .upsert(profileData);

    if (error) throw error;

    // Hide modal with GSAP
    const modal = document.getElementById('onboarding-modal');
    gsap.to(modal, { 
      opacity: 0, 
      duration: 0.3, 
      onComplete: () => {
        modal.style.display = 'none';
      }
    });

    // Complete login flow
    setUserRole(selectedRole);
    const displayName = getUserDisplayName(authUser);
    const avatarUrl = getUserAvatar(authUser);

    // Update name in DOM
    const nameEls = [document.getElementById('nav-user-name-display'), document.getElementById('dropdown-name-display')];
    nameEls.forEach(el => {
      if (el) el.textContent = displayName;
    });

    // Update avatar if available, otherwise set first letter
    const avatarEls = document.querySelectorAll('.nav-user-avatar');
    if (avatarUrl) {
      avatarEls.forEach(el => {
        el.style.backgroundImage = `url(${avatarUrl})`;
        el.style.backgroundSize = 'cover';
        el.textContent = '';
      });
    } else {
      const initial = displayName ? displayName.charAt(0) : 'م';
      avatarEls.forEach(el => {
        el.style.backgroundImage = 'none';
        el.textContent = initial;
      });
    }

    if (selectedRole === 'host') {
      showToast(`🏠 أهلاً بك يا ${displayName}! حساب المالك جاهز`);
      showPage('dashboard');
    } else {
      showToast(`🎓 أهلاً بك يا ${displayName}! ابحث عن سكنك الآن`);
      showPage('discover');
    }

  } catch (err) {
    console.error('Onboarding Error:', err);
    showToast('❌ حدث خطأ أثناء حفظ البيانات');
    btn.textContent = 'حفظ والبدء';
    btn.disabled = false;
  }
};

// Check for existing session on page load
(async function checkExistingSession() {
  const session = await getSession();
  if (session?.user) {
    authUser = session.user;
    console.log('🔐 Existing session found for:', session.user.email);
  }
})();

// ── Role Upgrade: Student → Host ──
window.showRoleUpgrade = function() {
  openModal('role-upgrade-modal');
};

window.confirmRoleUpgrade = async function() {
  try {
    if (authUser) {
      await upgradeToHost(authUser.id);
    }

    setUserRole('host');
    closeModal('role-upgrade-modal');
    showToast('🏠 تم تفعيل حساب المالك! يلا نضيف شقتك');
    showPage('dashboard');
  } catch (err) {
    console.error('Role upgrade error:', err);
    // Fallback: still upgrade locally even if DB fails
    setUserRole('host');
    closeModal('role-upgrade-modal');
    showToast('🏠 تم تفعيل حساب المالك!');
    showPage('dashboard');
  }
};

// Legacy compat — handleLogin for any remaining onclick references
window.handleLogin = function() {
  signInWithGoogle();
};

// ══════════════════════════════════════════════════════════════
//  TOAST NOTIFICATION SYSTEM
// ══════════════════════════════════════════════════════════════

function showToast(message, duration = 3000) {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  container.appendChild(toast);

  // Auto-dismiss
  setTimeout(() => {
    toast.classList.add('toast-out');
    setTimeout(() => toast.remove(), 350);
  }, duration);
}

window.showToast = showToast;

// ══════════════════════════════════════════════════════════════
//  WIZARD — 4-Step Host Listing
// ══════════════════════════════════════════════════════════════

let wizardStep = 1;
const WIZARD_TOTAL_STEPS = 4;

window.openWizard = function() {
  if (userRole !== 'host') {
    showToast('⛔ لازم تكون مسجّل كـ مالك عشان تضيف شقة');
    return;
  }

  wizardStep = 1;
  updateWizardUI();

  // Reset success state
  document.getElementById('wizard-success')?.classList.remove('active');
  document.querySelectorAll('.wizard-step').forEach(s => s.classList.remove('active'));
  document.querySelector('[data-wizard-step="1"]')?.classList.add('active');
  document.getElementById('wizard-footer').style.display = '';

  // Show modal
  const modal = document.getElementById('wizard-modal');
  if (modal) modal.classList.add('active');
  document.body.style.overflow = 'hidden';
};

window.closeWizard = function() {
  const modal = document.getElementById('wizard-modal');
  if (modal) modal.classList.remove('active');
  document.body.style.overflow = '';
};

window.wizardNext = function() {
  if (wizardStep >= WIZARD_TOTAL_STEPS) {
    // Submit
    wizardSubmit();
    return;
  }

  wizardStep++;
  updateWizardUI();
};

window.wizardPrev = function() {
  if (wizardStep <= 1) return;
  wizardStep--;
  updateWizardUI();
};

function updateWizardUI() {
  // Update steps visibility
  document.querySelectorAll('.wizard-step').forEach(s => s.classList.remove('active'));
  document.querySelector(`[data-wizard-step="${wizardStep}"]`)?.classList.add('active');

  // Update stepper progress
  document.querySelectorAll('.wizard-stepper-step').forEach((step, i) => {
    step.classList.remove('active', 'completed');
    if (i + 1 < wizardStep) step.classList.add('completed');
    if (i + 1 === wizardStep) step.classList.add('active');
  });

  // Update stepper labels
  document.querySelectorAll('.wizard-stepper-label').forEach((label, i) => {
    label.classList.remove('active', 'completed');
    if (i + 1 < wizardStep) label.classList.add('completed');
    if (i + 1 === wizardStep) label.classList.add('active');
  });

  // Update footer
  const prevBtn = document.getElementById('wizard-prev-btn');
  const nextBtn = document.getElementById('wizard-next-btn');
  const info = document.getElementById('wizard-step-info');

  if (prevBtn) prevBtn.style.display = wizardStep > 1 ? '' : 'none';
  if (nextBtn) nextBtn.textContent = wizardStep >= WIZARD_TOTAL_STEPS ? '📤 أرسل للمراجعة' : 'التالي →';
  if (info) info.textContent = `الخطوة ${wizardStep} من ${WIZARD_TOTAL_STEPS}`;
}

function wizardSubmit() {
  // Show success state
  document.querySelectorAll('.wizard-step').forEach(s => s.classList.remove('active'));
  document.getElementById('wizard-success')?.classList.add('active');
  document.getElementById('wizard-footer').style.display = 'none';

  showToast('✅ تم إرسال شقتك للمراجعة — هنرد عليك في 24 ساعة');
}

// ── Wizard chip toggle utility ──
window.toggleWizChip = function(chip, groupId, singleSelect = false) {
  const group = document.getElementById(groupId);
  if (!group) return;

  if (singleSelect) {
    group.querySelectorAll('.wizard-chip').forEach(c => c.classList.remove('selected'));
    chip.classList.add('selected');
  } else {
    chip.classList.toggle('selected');
  }
};

// ── Wire dashboard "ضيف شقة جديدة" button ──
document.addEventListener('DOMContentLoaded', () => {
  // The dashboard has a "+ ضيف شقة جديدة" button
  const addListingBtn = document.querySelector('.dashboard-header .btn-accent');
  if (addListingBtn && addListingBtn.textContent.includes('ضيف شقة')) {
    addListingBtn.onclick = (e) => {
      e.preventDefault();
      openWizard();
    };
  }
});

// ══════════════════════════════════════════════════════════════
//  ADMIN BACKOFFICE — Tab Switching & Actions
// ══════════════════════════════════════════════════════════════

window.setAdminTab = function(btn, tabId) {
  // Deactivate all tabs & nav items
  document.querySelectorAll('.admin-tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.admin-nav-item').forEach(n => n.classList.remove('active'));

  // Activate selected
  const tab = document.getElementById(tabId);
  if (tab) tab.classList.add('active');
  if (btn) btn.classList.add('active');
};

window.handleAdminAction = async function(type, id, action) {
  try {
    if (type === 'kyc') {
      await updateUserKYC(id, action);
      const label = action === 'approved' ? '✅ تم قبول المالك' : '❌ تم رفض المالك';
      showToast(label);
    } else if (type === 'listing') {
      await updatePropertyStatus(id, action);
      const label = action === 'approved' ? '✅ تم نشر الشقة' : '❌ تم رفض الشقة';
      showToast(label);
    } else if (type === 'escrow') {
      await handleEscrowAction(id, action);
      const label = action === 'released' ? '💰 تم تحرير المبلغ للمالك' : '↩️ تم استرجاع المبلغ للطالب';
      showToast(label);
    }
  } catch (err) {
    console.error('Admin action failed:', err);
    showToast('❌ حصل خطأ — حاول تاني');
  }
};

// ── Secret Admin Shortcut: Ctrl+Shift+A ──
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.shiftKey && e.key === 'A') {
    e.preventDefault();
    if (userRole === 'admin') {
      showPage('admin');
      showToast('🛡️ لوحة الإدارة');
    } else {
      // Quick admin login for development
      setUserRole('admin');
      showPage('admin');
      showToast('🛡️ تم تفعيل وضع الإدارة');
    }
  }
});
