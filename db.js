/* ══════════════════════════════════════════════════════════════
   سكن (Sakan) — Data Access Layer
   Async-first API — Falls back to mock data when Supabase
   is not connected. Swap internals when DB goes live.
   ══════════════════════════════════════════════════════════════ */

import { supabase, isSupabaseConnected } from './supabase.js';

// ══════════════════════════════════════════════════════════════
//  MOCK DATA — 24 Geolocated Properties (moved from main.js)
// ══════════════════════════════════════════════════════════════
const MOCK_PROPERTIES = [
  // ── Near BUC (جامعة بدر) — 30.1419, 31.7441 ──
  {
    id: 1, title: 'شقة مفروشة بالكامل — الحي الأول',
    type: 'شقة', location: '5 دقايق من BUC',
    price: 3500, rating: 4.8, reviews: 23,
    badges: ['verified', 'superhost'], rooms: '2 أوض', size: '90 م²',
    emoji: '🏢', color: '#F5E6CA',
    lat: 30.1435, lng: 31.7465,
    distance_buc: 0.5, distance_eru: 11.2,
    gender: 'مختلط', isFurnished: true,
    amenities: ['wifi', 'ac', 'kitchen', 'washer', 'parking'],
    host_id: 'host-001', status: 'approved',
  },
  {
    id: 2, title: 'أوضة مشتركة — الحي التاني',
    type: 'مشترك', location: '10 دقايق من BUC',
    price: 1800, rating: 4.5, reviews: 15,
    badges: ['verified'], rooms: 'سرير في أوضة مشتركة', size: '25 م²',
    emoji: '🛏️', color: '#D5F5E3',
    lat: 30.1390, lng: 31.7490,
    distance_buc: 0.8, distance_eru: 11.5,
    gender: 'شباب', isFurnished: true,
    amenities: ['wifi', 'ac'],
    host_id: 'host-002', status: 'approved',
  },
  {
    id: 3, title: 'استوديو مودرن — شارع الجامعة',
    type: 'استوديو', location: '3 دقايق من BUC',
    price: 2500, rating: 4.9, reviews: 31,
    badges: ['verified', 'featured'], rooms: 'استوديو مفتوح', size: '45 م²',
    emoji: '✨', color: '#D6EAF8',
    lat: 30.1425, lng: 31.7430,
    distance_buc: 0.3, distance_eru: 11.0,
    gender: 'مختلط', isFurnished: true,
    amenities: ['wifi', 'ac', 'kitchen'],
    host_id: 'host-001', status: 'approved',
  },
  {
    id: 4, title: 'شقة فاخرة — المنطقة السكنية',
    type: 'شقة', location: '15 دقيقة من BUC',
    price: 4200, rating: 4.7, reviews: 12,
    badges: ['verified', 'superhost'], rooms: '3 أوض', size: '120 م²',
    emoji: '🏠', color: '#FADBD8',
    lat: 30.1470, lng: 31.7380,
    distance_buc: 1.2, distance_eru: 10.5,
    gender: 'مختلط', isFurnished: true,
    amenities: ['wifi', 'ac', 'kitchen', 'washer', 'parking'],
    host_id: 'host-003', status: 'approved',
  },
  {
    id: 5, title: 'أوضة فردية مفروشة — الحي التالت',
    type: 'فردي', location: '8 دقايق من BUC',
    price: 2000, rating: 4.6, reviews: 8,
    badges: ['verified'], rooms: 'أوضة فردية', size: '20 م²',
    emoji: '🪑', color: '#E8DAEF',
    lat: 30.1405, lng: 31.7510,
    distance_buc: 0.7, distance_eru: 11.6,
    gender: 'شباب', isFurnished: true,
    amenities: ['wifi', 'ac'],
    host_id: 'host-002', status: 'approved',
  },
  {
    id: 6, title: 'فندق النيل — أوضة طلابية',
    type: 'استوديو', location: '12 دقيقة من BUC',
    price: 3000, rating: 4.4, reviews: 45,
    badges: ['verified'], rooms: 'أوضة فندقية', size: '30 م²',
    emoji: '🏨', color: '#FCF3CF',
    lat: 30.1350, lng: 31.7420,
    distance_buc: 1.0, distance_eru: 11.0,
    gender: 'مختلط', isFurnished: true,
    amenities: ['wifi', 'ac', 'kitchen'],
    host_id: 'host-004', status: 'approved',
  },
  {
    id: 7, title: 'شقة جنب البوابة الرئيسية',
    type: 'شقة', location: '2 دقيقة من BUC',
    price: 3800, rating: 4.9, reviews: 38,
    badges: ['verified', 'superhost'], rooms: '2 أوض', size: '85 م²',
    emoji: '🏢', color: '#D5F5E3',
    lat: 30.1415, lng: 31.7455,
    distance_buc: 0.2, distance_eru: 11.1,
    gender: 'مختلط', isFurnished: true,
    amenities: ['wifi', 'ac', 'kitchen', 'washer'],
    host_id: 'host-001', status: 'approved',
  },
  {
    id: 8, title: 'استوديو اقتصادي — الحي الأول',
    type: 'استوديو', location: '7 دقايق من BUC',
    price: 1500, rating: 4.3, reviews: 19,
    badges: ['verified'], rooms: 'استوديو', size: '30 م²',
    emoji: '✨', color: '#D6EAF8',
    lat: 30.1450, lng: 31.7475,
    distance_buc: 0.6, distance_eru: 11.3,
    gender: 'مختلط', isFurnished: false,
    amenities: ['wifi'],
    host_id: 'host-005', status: 'approved',
  },
  {
    id: 9, title: 'أوضة مشتركة بنات — السكن الجامعي',
    type: 'مشترك', location: '5 دقايق من BUC',
    price: 1200, rating: 4.7, reviews: 52,
    badges: ['verified', 'featured'], rooms: 'سرير مشترك', size: '20 م²',
    emoji: '🛏️', color: '#FADBD8',
    lat: 30.1400, lng: 31.7435,
    distance_buc: 0.4, distance_eru: 11.0,
    gender: 'بنات', isFurnished: true,
    amenities: ['wifi', 'ac', 'washer'],
    host_id: 'host-003', status: 'approved',
  },
  {
    id: 10, title: 'شقة عائلية — المنطقة الهادية',
    type: 'شقة', location: '20 دقيقة من BUC',
    price: 5500, rating: 4.8, reviews: 7,
    badges: ['verified', 'superhost'], rooms: '4 أوض', size: '150 م²',
    emoji: '🏠', color: '#E8DAEF',
    lat: 30.1500, lng: 31.7350,
    distance_buc: 1.8, distance_eru: 10.0,
    gender: 'مختلط', isFurnished: true,
    amenities: ['wifi', 'ac', 'kitchen', 'washer', 'parking'],
    host_id: 'host-001', status: 'approved',
  },
  {
    id: 11, title: 'أوضة فردية مكيفة — الحي الرابع',
    type: 'فردي', location: '12 دقيقة من BUC',
    price: 2200, rating: 4.5, reviews: 14,
    badges: ['verified'], rooms: 'أوضة فردية', size: '22 م²',
    emoji: '🪑', color: '#FCF3CF',
    lat: 30.1380, lng: 31.7500,
    distance_buc: 1.0, distance_eru: 11.5,
    gender: 'شباب', isFurnished: true,
    amenities: ['wifi', 'ac'],
    host_id: 'host-002', status: 'approved',
  },
  {
    id: 12, title: 'شقة مودرن — شارع الخدمات',
    type: 'شقة', location: '10 دقايق من BUC',
    price: 4000, rating: 4.6, reviews: 26,
    badges: ['verified'], rooms: '2 أوض', size: '95 م²',
    emoji: '🏢', color: '#F5E6CA',
    lat: 30.1360, lng: 31.7460,
    distance_buc: 0.9, distance_eru: 11.2,
    gender: 'مختلط', isFurnished: false,
    amenities: ['wifi', 'ac', 'kitchen', 'parking'],
    host_id: 'host-004', status: 'approved',
  },
  // ── Near ERU (المصرية الروسية) — 30.1177, 31.6350 ──
  {
    id: 13, title: 'أوضة فردية — جنب ERU',
    type: 'فردي', location: '3 دقايق من ERU',
    price: 1600, rating: 4.4, reviews: 21,
    badges: ['verified'], rooms: 'أوضة فردية', size: '18 م²',
    emoji: '🪑', color: '#D5F5E3',
    lat: 30.1190, lng: 31.6370,
    distance_buc: 11.0, distance_eru: 0.3,
    gender: 'شباب', isFurnished: true,
    amenities: ['wifi'],
    host_id: 'host-006', status: 'approved',
  },
  {
    id: 14, title: 'شقة مفروشة — حي الجامعة الروسية',
    type: 'شقة', location: '5 دقايق من ERU',
    price: 2800, rating: 4.7, reviews: 18,
    badges: ['verified', 'superhost'], rooms: '2 أوض', size: '80 م²',
    emoji: '🏢', color: '#D6EAF8',
    lat: 30.1160, lng: 31.6330,
    distance_buc: 11.3, distance_eru: 0.5,
    gender: 'مختلط', isFurnished: true,
    amenities: ['wifi', 'ac', 'kitchen', 'washer'],
    host_id: 'host-006', status: 'approved',
  },
  {
    id: 15, title: 'استوديو بإطلالة — ERU',
    type: 'استوديو', location: '7 دقايق من ERU',
    price: 2200, rating: 4.8, reviews: 29,
    badges: ['verified', 'featured'], rooms: 'استوديو', size: '40 م²',
    emoji: '✨', color: '#FADBD8',
    lat: 30.1200, lng: 31.6380,
    distance_buc: 10.8, distance_eru: 0.6,
    gender: 'مختلط', isFurnished: true,
    amenities: ['wifi', 'ac', 'kitchen'],
    host_id: 'host-007', status: 'approved',
  },
  {
    id: 16, title: 'أوضة مشتركة اقتصادية — ERU',
    type: 'مشترك', location: '8 دقايق من ERU',
    price: 1100, rating: 4.2, reviews: 34,
    badges: ['verified'], rooms: 'سرير مشترك', size: '15 م²',
    emoji: '🛏️', color: '#E8DAEF',
    lat: 30.1155, lng: 31.6360,
    distance_buc: 11.5, distance_eru: 0.7,
    gender: 'شباب', isFurnished: true,
    amenities: ['wifi'],
    host_id: 'host-007', status: 'approved',
  },
  {
    id: 17, title: 'شقة كبيرة — شارع النيل الروسي',
    type: 'شقة', location: '12 دقيقة من ERU',
    price: 3200, rating: 4.6, reviews: 11,
    badges: ['verified'], rooms: '3 أوض', size: '110 م²',
    emoji: '🏠', color: '#FCF3CF',
    lat: 30.1210, lng: 31.6310,
    distance_buc: 11.5, distance_eru: 1.0,
    gender: 'مختلط', isFurnished: true,
    amenities: ['wifi', 'ac', 'kitchen', 'washer', 'parking'],
    host_id: 'host-008', status: 'approved',
  },
  {
    id: 18, title: 'فندق الشروق — أوضة طلابية',
    type: 'استوديو', location: '15 دقيقة من ERU',
    price: 2600, rating: 4.3, reviews: 41,
    badges: ['verified'], rooms: 'أوضة فندقية', size: '28 م²',
    emoji: '🏨', color: '#F5E6CA',
    lat: 30.1140, lng: 31.6340,
    distance_buc: 11.8, distance_eru: 1.2,
    gender: 'مختلط', isFurnished: true,
    amenities: ['wifi', 'ac'],
    host_id: 'host-008', status: 'approved',
  },
  // ── Badr City Center (between BUC & ERU) ──
  {
    id: 19, title: 'شقة وسط المدينة — الحي المركزي',
    type: 'شقة', location: '12 دقيقة من الجامعتين',
    price: 3600, rating: 4.5, reviews: 16,
    badges: ['verified'], rooms: '2 أوض', size: '88 م²',
    emoji: '🏢', color: '#D5F5E3',
    lat: 30.1300, lng: 31.7000,
    distance_buc: 4.5, distance_eru: 6.5,
    gender: 'مختلط', isFurnished: true,
    amenities: ['wifi', 'ac', 'kitchen', 'parking'],
    host_id: 'host-004', status: 'approved',
  },
  {
    id: 20, title: 'أوضة فردية — شارع التسعين',
    type: 'فردي', location: '15 دقيقة من BUC',
    price: 1900, rating: 4.4, reviews: 22,
    badges: ['verified'], rooms: 'أوضة فردية', size: '24 م²',
    emoji: '🪑', color: '#D6EAF8',
    lat: 30.1320, lng: 31.7100,
    distance_buc: 3.5, distance_eru: 7.5,
    gender: 'بنات', isFurnished: true,
    amenities: ['wifi', 'ac', 'washer'],
    host_id: 'host-005', status: 'approved',
  },
  {
    id: 21, title: 'استوديو فاخر — المول التجاري',
    type: 'استوديو', location: '10 دقايق من الجامعتين',
    price: 2800, rating: 4.8, reviews: 33,
    badges: ['verified', 'superhost'], rooms: 'استوديو', size: '50 م²',
    emoji: '✨', color: '#FADBD8',
    lat: 30.1280, lng: 31.6900,
    distance_buc: 5.5, distance_eru: 5.5,
    gender: 'مختلط', isFurnished: true,
    amenities: ['wifi', 'ac', 'kitchen', 'parking'],
    host_id: 'host-003', status: 'approved',
  },
  {
    id: 22, title: 'أوضة مشتركة طلاب — الحي الخامس',
    type: 'مشترك', location: '18 دقيقة من BUC',
    price: 1400, rating: 4.3, reviews: 27,
    badges: ['verified'], rooms: 'سرير مشترك', size: '18 م²',
    emoji: '🛏️', color: '#E8DAEF',
    lat: 30.1340, lng: 31.7150,
    distance_buc: 3.0, distance_eru: 8.0,
    gender: 'شباب', isFurnished: true,
    amenities: ['wifi'],
    host_id: 'host-005', status: 'approved',
  },
  {
    id: 23, title: 'شقة جديدة — التجمع السكني',
    type: 'شقة', location: '20 دقيقة من ERU',
    price: 4500, rating: 4.9, reviews: 5,
    badges: ['verified', 'featured'], rooms: '3 أوض', size: '130 م²',
    emoji: '🏠', color: '#FCF3CF',
    lat: 30.1260, lng: 31.6800,
    distance_buc: 6.5, distance_eru: 4.5,
    gender: 'مختلط', isFurnished: false,
    amenities: ['wifi', 'ac', 'kitchen', 'washer', 'parking'],
    host_id: 'host-006', status: 'approved',
  },
  {
    id: 24, title: 'فندق بدر بلازا — جناح طلابي',
    type: 'استوديو', location: 'وسط مدينة بدر',
    price: 3300, rating: 4.5, reviews: 56,
    badges: ['verified', 'superhost'], rooms: 'جناح فندقي', size: '35 م²',
    emoji: '🏨', color: '#F5E6CA',
    lat: 30.1310, lng: 31.7050,
    distance_buc: 4.0, distance_eru: 7.0,
    gender: 'مختلط', isFurnished: true,
    amenities: ['wifi', 'ac', 'kitchen'],
    host_id: 'host-004', status: 'approved',
  },
];

// ══════════════════════════════════════════════════════════════
//  MOCK BOOKINGS
// ══════════════════════════════════════════════════════════════
const MOCK_BOOKINGS = [
  {
    id: 'bk-001', property_id: 1, student_id: 'stu-001', host_id: 'host-001',
    student_name: 'أحمد علي', student_uni: 'BUC — سنة 3', student_avatar: 'أ',
    property_title: 'شقة الحي الأول',
    move_in_date: '2026-09-01', duration_months: 9,
    monthly_rent: 3500, service_fee: 105, deposit: 3500, total_amount: 7105,
    status: 'pending', created_at: '2026-06-15',
  },
  {
    id: 'bk-002', property_id: 2, student_id: 'stu-002', host_id: 'host-002',
    student_name: 'نور حسن', student_uni: 'ERU — سنة 2', student_avatar: 'ن',
    property_title: 'غرفة مشتركة — الحي الثاني',
    move_in_date: '2026-09-05', duration_months: 4,
    monthly_rent: 1800, service_fee: 54, deposit: 1800, total_amount: 3654,
    status: 'pending', created_at: '2026-06-14',
  },
  {
    id: 'bk-003', property_id: 1, student_id: 'stu-003', host_id: 'host-001',
    student_name: 'مريم سعيد', student_uni: 'BUC — سنة 4', student_avatar: 'م',
    property_title: 'شقة الحي الأول',
    move_in_date: '2026-08-28', duration_months: 12,
    monthly_rent: 3500, service_fee: 105, deposit: 3500, total_amount: 7105,
    status: 'confirmed', created_at: '2026-06-10',
  },
  {
    id: 'bk-004', property_id: 3, student_id: 'stu-004', host_id: 'host-001',
    student_name: 'عمر خالد', student_uni: 'ERU — سنة 1', student_avatar: 'ع',
    property_title: 'استوديو — شارع الجامعة',
    move_in_date: '2026-08-20', duration_months: 9,
    monthly_rent: 2500, service_fee: 75, deposit: 2500, total_amount: 5075,
    status: 'confirmed', created_at: '2026-06-08',
  },
  {
    id: 'bk-005', property_id: 14, student_id: 'stu-005', host_id: 'host-006',
    student_name: 'سارة عبد الرحمن', student_uni: 'ERU — سنة 3', student_avatar: 'س',
    property_title: 'شقة مفروشة — حي الجامعة الروسية',
    move_in_date: '2026-09-10', duration_months: 6,
    monthly_rent: 2800, service_fee: 84, deposit: 2800, total_amount: 5684,
    status: 'active', created_at: '2026-05-20',
  },
];

// ══════════════════════════════════════════════════════════════
//  MOCK ESCROW TRANSACTIONS
// ══════════════════════════════════════════════════════════════
const MOCK_ESCROW = [
  {
    id: 'esc-001', booking_id: 'bk-003', amount: 7105, type: 'hold',
    status: 'held', student_name: 'مريم سعيد', host_name: 'خالد محمد',
    property_title: 'شقة الحي الأول',
    notes: 'First month + deposit held', authorized_by: null,
    created_at: '2026-06-10', released_at: null,
  },
  {
    id: 'esc-002', booking_id: 'bk-004', amount: 5075, type: 'hold',
    status: 'held', student_name: 'عمر خالد', host_name: 'خالد محمد',
    property_title: 'استوديو — شارع الجامعة',
    notes: 'First month + deposit held', authorized_by: null,
    created_at: '2026-06-08', released_at: null,
  },
  {
    id: 'esc-003', booking_id: 'bk-005', amount: 5684, type: 'release',
    status: 'released', student_name: 'سارة عبد الرحمن', host_name: 'محمد إبراهيم',
    property_title: 'شقة مفروشة — حي الجامعة الروسية',
    notes: 'Student confirmed arrival — released to host', authorized_by: 'admin-001',
    created_at: '2026-05-20', released_at: '2026-05-25',
  },
];

// ══════════════════════════════════════════════════════════════
//  MOCK PENDING APPROVALS (KYC + Listings)
// ══════════════════════════════════════════════════════════════
const MOCK_PENDING_HOSTS = [
  {
    id: 'kyc-001', user_id: 'host-009', name: 'محمود أحمد', email: 'mahmoud@gmail.com',
    phone: '01012345678', national_id_url: null,
    contract_url: null, submitted_at: '2026-06-17',
    kyc_status: 'pending', properties_count: 0,
  },
  {
    id: 'kyc-002', user_id: 'host-010', name: 'فاطمة حسين', email: 'fatma.h@gmail.com',
    phone: '01098765432', national_id_url: null,
    contract_url: null, submitted_at: '2026-06-16',
    kyc_status: 'pending', properties_count: 0,
  },
];

const MOCK_PENDING_LISTINGS = [
  {
    id: 25, host_id: 'host-008', host_name: 'عبد الله سمير',
    title: 'شقة جديدة — شارع المدرسة', type: 'شقة',
    price: 2900, location: 'الحي الخامس — بدر', size: '75 م²',
    status: 'pending', submitted_at: '2026-06-18',
  },
  {
    id: 26, host_id: 'host-007', host_name: 'ياسمين طارق',
    title: 'استوديو فاخر — جنب ERU', type: 'استوديو',
    price: 2100, location: 'حي الجامعة الروسية', size: '38 م²',
    status: 'pending', submitted_at: '2026-06-17',
  },
];

// ══════════════════════════════════════════════════════════════
//  MOCK PLATFORM METRICS (Admin Dashboard)
// ══════════════════════════════════════════════════════════════
const MOCK_METRICS = {
  active_students: 2847,
  active_hosts: 156,
  total_properties: 24,
  occupied_rooms: 18,
  occupancy_rate: 75,
  monthly_revenue: 42650,
  escrow_balance: 12180,
  pending_approvals: 4,
  platform_rating: 4.8,
  total_bookings: 156,
  active_bookings: 18,
  disputes: 1,
};


// ══════════════════════════════════════════════════════════════
//  PUBLIC API — Properties
// ══════════════════════════════════════════════════════════════

/**
 * Fetch all approved properties (for discover page).
 * When Supabase is connected, queries the `properties` table.
 * Otherwise returns mock data.
 */
export async function fetchProperties() {
  if (isSupabaseConnected()) {
    console.log('🔌 Supabase connected — querying properties table...');
    const { data, error } = await supabase
      .from('properties')
      .select('*')
      .eq('status', 'approved')
      .order('created_at', { ascending: false });
    if (error) {
      console.warn('⚠️ Supabase query failed (tables may not exist yet):', error.message);
      console.log('📦 Falling back to mock data (24 properties)');
      return MOCK_PROPERTIES;
    }
    if (data.length === 0) {
      console.log('📭 Properties table is empty — using mock data');
      return MOCK_PROPERTIES;
    }
    console.log(`✅ Fetched ${data.length} properties from Supabase`);
    return data;
  }
  // Mock: simulate network delay
  console.log('📦 Supabase not connected — serving mock data');
  return new Promise(resolve => setTimeout(() => resolve([...MOCK_PROPERTIES]), 80));
}

/**
 * Fetch a single property by ID.
 */
export async function fetchPropertyById(id) {
  if (isSupabaseConnected()) {
    const { data, error } = await supabase
      .from('properties')
      .select('*')
      .eq('id', id)
      .single();
    if (error) return MOCK_PROPERTIES.find(p => p.id === id) || null;
    return data;
  }
  return Promise.resolve(MOCK_PROPERTIES.find(p => p.id === id) || null);
}

/**
 * Create a new property listing (from host wizard).
 */
export async function createProperty(propertyData) {
  if (isSupabaseConnected()) {
    const { data, error } = await supabase
      .from('properties')
      .insert({ ...propertyData, status: 'pending' })
      .select()
      .single();
    if (error) throw error;
    return data;
  }
  // Mock: simulate creation
  const newProperty = {
    ...propertyData,
    id: Date.now(),
    status: 'pending',
    rating: 0,
    reviews: 0,
    created_at: new Date().toISOString(),
  };
  console.log('🏠 [Mock] Property created:', newProperty);
  return Promise.resolve(newProperty);
}


// ══════════════════════════════════════════════════════════════
//  PUBLIC API — Bookings
// ══════════════════════════════════════════════════════════════

/**
 * Create a new booking with escrow hold.
 */
export async function createBooking(bookingData) {
  if (isSupabaseConnected()) {
    const { data, error } = await supabase
      .from('bookings')
      .insert({ ...bookingData, status: 'pending' })
      .select()
      .single();
    if (error) throw error;
    return data;
  }
  const newBooking = {
    ...bookingData,
    id: `bk-${Date.now()}`,
    status: 'pending',
    created_at: new Date().toISOString(),
  };
  console.log('📋 [Mock] Booking created:', newBooking);
  return Promise.resolve(newBooking);
}

/**
 * Fetch bookings for a host.
 */
export async function fetchBookingsForHost(hostId) {
  if (isSupabaseConnected()) {
    const { data, error } = await supabase
      .from('bookings')
      .select('*, properties(title), users!bookings_student_id_fkey(full_name, university)')
      .eq('host_id', hostId)
      .order('created_at', { ascending: false });
    if (error) return MOCK_BOOKINGS;
    return data;
  }
  return Promise.resolve([...MOCK_BOOKINGS]);
}

/**
 * Fetch bookings for a student.
 */
export async function fetchBookingsForStudent(studentId) {
  if (isSupabaseConnected()) {
    const { data, error } = await supabase
      .from('bookings')
      .select('*, properties(title, location, emoji, color)')
      .eq('student_id', studentId)
      .order('created_at', { ascending: false });
    if (error) return MOCK_BOOKINGS.filter(b => b.student_id === studentId);
    return data;
  }
  return Promise.resolve(MOCK_BOOKINGS.filter(b => b.student_id === studentId));
}

/**
 * Update booking status (accept/reject by host).
 */
export async function updateBookingStatus(bookingId, status) {
  if (isSupabaseConnected()) {
    const { error } = await supabase
      .from('bookings')
      .update({ status })
      .eq('id', bookingId);
    if (error) throw error;
  }
  // Mock update
  const booking = MOCK_BOOKINGS.find(b => b.id === bookingId);
  if (booking) booking.status = status;
  console.log(`📋 [Mock] Booking ${bookingId} → ${status}`);
  return Promise.resolve({ success: true });
}


// ══════════════════════════════════════════════════════════════
//  PUBLIC API — Admin Operations
// ══════════════════════════════════════════════════════════════

/**
 * Fetch platform-wide metrics for admin dashboard.
 */
export async function fetchPlatformMetrics() {
  if (isSupabaseConnected()) {
    // In production: aggregate queries or materialized view
    const { data, error } = await supabase.rpc('get_platform_metrics');
    if (error) return { ...MOCK_METRICS };
    return data;
  }
  return Promise.resolve({ ...MOCK_METRICS });
}

/**
 * Fetch the escrow ledger for admin.
 */
export async function fetchEscrowLedger() {
  if (isSupabaseConnected()) {
    const { data, error } = await supabase
      .from('escrow_transactions')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) return [...MOCK_ESCROW];
    return data;
  }
  return Promise.resolve([...MOCK_ESCROW]);
}

/**
 * Fetch pending host KYC approvals.
 */
export async function fetchPendingApprovals() {
  return Promise.resolve({
    hosts: [...MOCK_PENDING_HOSTS],
    listings: [...MOCK_PENDING_LISTINGS],
  });
}

/**
 * Approve or reject a property listing.
 */
export async function updatePropertyStatus(propertyId, status, reason = '') {
  if (isSupabaseConnected()) {
    const { error } = await supabase
      .from('properties')
      .update({ status })
      .eq('id', propertyId);
    if (error) throw error;
  }
  console.log(`🏠 [Mock] Property ${propertyId} → ${status} (${reason})`);
  return Promise.resolve({ success: true });
}

/**
 * Approve or reject a host KYC application.
 */
export async function updateUserKYC(userId, kycStatus, reason = '') {
  if (isSupabaseConnected()) {
    const { error } = await supabase
      .from('users')
      .update({ kyc_status: kycStatus })
      .eq('id', userId);
    if (error) throw error;
  }
  console.log(`👤 [Mock] User ${userId} KYC → ${kycStatus} (${reason})`);
  return Promise.resolve({ success: true });
}

/**
 * Release or refund escrow funds.
 */
export async function handleEscrowAction(escrowId, action, notes = '') {
  if (isSupabaseConnected()) {
    const { error } = await supabase
      .from('escrow_transactions')
      .update({
        status: action, // 'released' | 'refunded'
        notes,
        released_at: new Date().toISOString(),
      })
      .eq('id', escrowId);
    if (error) throw error;
  }
  const tx = MOCK_ESCROW.find(e => e.id === escrowId);
  if (tx) {
    tx.status = action;
    tx.notes = notes;
    tx.released_at = new Date().toISOString();
  }
  console.log(`💰 [Mock] Escrow ${escrowId} → ${action}`);
  return Promise.resolve({ success: true });
}
