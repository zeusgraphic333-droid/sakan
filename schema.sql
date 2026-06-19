-- ══════════════════════════════════════════════════════════════
--  سكن (Sakan) — PostgreSQL Schema Blueprint
--  Supabase Relational Database Architecture
--  ──────────────────────────────────────────────────────────────
--  HOW TO USE:
--  1. Go to https://supabase.com/dashboard → Your Project → SQL Editor
--  2. Paste this entire file and click "Run"
--  3. Copy your Project URL + anon key into .env:
--       VITE_SUPABASE_URL=https://xxxx.supabase.co
--       VITE_SUPABASE_ANON_KEY=eyJ...
--  4. The app's db.js layer auto-switches from mock → live queries
-- ══════════════════════════════════════════════════════════════


-- ┌─────────────────────────────────────────────────────────────┐
-- │  0. EXTENSIONS                                              │
-- └─────────────────────────────────────────────────────────────┘
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";


-- ┌─────────────────────────────────────────────────────────────┐
-- │  1. ENUMS                                                   │
-- └─────────────────────────────────────────────────────────────┘
CREATE TYPE user_role AS ENUM ('student', 'host', 'admin');
CREATE TYPE kyc_status AS ENUM ('pending', 'approved', 'rejected');
CREATE TYPE property_type AS ENUM ('فردي', 'مشترك', 'شقة', 'استوديو');
CREATE TYPE property_status AS ENUM ('pending', 'approved', 'rejected', 'archived');
CREATE TYPE gender_rule AS ENUM ('شباب', 'بنات', 'مختلط');
CREATE TYPE booking_status AS ENUM ('pending', 'confirmed', 'active', 'completed', 'cancelled', 'disputed');
CREATE TYPE escrow_type AS ENUM ('hold', 'release', 'refund');
CREATE TYPE escrow_status AS ENUM ('held', 'released', 'refunded', 'disputed');
CREATE TYPE review_type AS ENUM ('student_to_host', 'host_to_student');


-- ┌─────────────────────────────────────────────────────────────┐
-- │  2. USERS TABLE                                             │
-- │  Extends Supabase Auth (auth.users) with profile data       │
-- └─────────────────────────────────────────────────────────────┘
CREATE TABLE public.users (
  id            UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role          user_role     NOT NULL DEFAULT 'student',
  full_name     TEXT          NOT NULL,
  email         TEXT          NOT NULL UNIQUE,
  avatar_url    TEXT,
  university    TEXT,                            -- 'BUC' | 'ERU' | null
  student_id    TEXT,                            -- University ID number
  phone         TEXT,
  national_id_url TEXT,                          -- Supabase Storage path
  contract_url  TEXT,                            -- Supabase Storage path
  kyc_status    kyc_status    NOT NULL DEFAULT 'pending',
  is_verified   BOOLEAN       NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

-- Auto-update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER set_users_updated_at
  BEFORE UPDATE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();


-- ┌─────────────────────────────────────────────────────────────┐
-- │  3. PROPERTIES TABLE                                        │
-- │  Listings created by hosts, approved by admin                │
-- └─────────────────────────────────────────────────────────────┘
CREATE TABLE public.properties (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  host_id       UUID          NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  title         TEXT          NOT NULL,
  type          property_type NOT NULL,
  location      TEXT          NOT NULL,
  price         INTEGER       NOT NULL CHECK (price > 0),
  rooms         TEXT,
  size          TEXT,
  lat           DOUBLE PRECISION NOT NULL,
  lng           DOUBLE PRECISION NOT NULL,
  distance_buc  DOUBLE PRECISION,               -- km from BUC campus
  distance_eru  DOUBLE PRECISION,               -- km from ERU campus
  gender        gender_rule   NOT NULL DEFAULT 'مختلط',
  is_furnished  BOOLEAN       NOT NULL DEFAULT FALSE,
  amenities     TEXT[]        DEFAULT '{}',      -- ['wifi','ac','kitchen','washer','parking']
  photo_urls    TEXT[]        DEFAULT '{}',      -- Supabase Storage paths
  rules         TEXT,
  rating        NUMERIC(2,1)  DEFAULT 0,
  review_count  INTEGER       DEFAULT 0,
  status        property_status NOT NULL DEFAULT 'pending',
  availability  JSONB         DEFAULT '{}',      -- Calendar blocked dates
  emoji         TEXT          DEFAULT '🏢',
  color         TEXT          DEFAULT '#D6EAF8',
  badges        TEXT[]        DEFAULT '{}',      -- ['verified','superhost','featured']
  created_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

-- Index for fast geo/filter queries
CREATE INDEX idx_properties_status ON public.properties(status);
CREATE INDEX idx_properties_host ON public.properties(host_id);
CREATE INDEX idx_properties_price ON public.properties(price);
CREATE INDEX idx_properties_geo ON public.properties(lat, lng);


-- ┌─────────────────────────────────────────────────────────────┐
-- │  4. BOOKINGS TABLE                                          │
-- │  Student reservations with escrow lifecycle                  │
-- └─────────────────────────────────────────────────────────────┘
CREATE TABLE public.bookings (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  property_id   UUID          NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  student_id    UUID          NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  host_id       UUID          NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  move_in_date  DATE          NOT NULL,
  duration_months INTEGER     NOT NULL CHECK (duration_months > 0),
  monthly_rent  INTEGER       NOT NULL CHECK (monthly_rent > 0),
  service_fee   INTEGER       NOT NULL DEFAULT 0,   -- 3% platform fee
  deposit       INTEGER       NOT NULL DEFAULT 0,
  total_amount  INTEGER       NOT NULL CHECK (total_amount > 0),
  status        booking_status NOT NULL DEFAULT 'pending',
  created_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_bookings_student ON public.bookings(student_id);
CREATE INDEX idx_bookings_host ON public.bookings(host_id);
CREATE INDEX idx_bookings_property ON public.bookings(property_id);
CREATE INDEX idx_bookings_status ON public.bookings(status);


-- ┌─────────────────────────────────────────────────────────────┐
-- │  5. ESCROW TRANSACTIONS TABLE                               │
-- │  Financial ledger for holding/releasing/refunding funds      │
-- └─────────────────────────────────────────────────────────────┘
CREATE TABLE public.escrow_transactions (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  booking_id    UUID          NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
  amount        INTEGER       NOT NULL CHECK (amount > 0),
  type          escrow_type   NOT NULL,
  status        escrow_status NOT NULL DEFAULT 'held',
  notes         TEXT,
  authorized_by UUID          REFERENCES public.users(id),  -- admin who approved
  created_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  released_at   TIMESTAMPTZ
);

CREATE INDEX idx_escrow_booking ON public.escrow_transactions(booking_id);
CREATE INDEX idx_escrow_status ON public.escrow_transactions(status);


-- ┌─────────────────────────────────────────────────────────────┐
-- │  6. REVIEWS TABLE                                           │
-- │  Bidirectional reviews (student↔host) tied to bookings       │
-- └─────────────────────────────────────────────────────────────┘
CREATE TABLE public.reviews (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  booking_id    UUID          NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  reviewer_id   UUID          NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  reviewee_id   UUID          NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  property_id   UUID          NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  rating        INTEGER       NOT NULL CHECK (rating >= 1 AND rating <= 5),
  comment       TEXT,
  type          review_type   NOT NULL,
  created_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW(),

  -- Prevent duplicate reviews per booking per reviewer
  UNIQUE(booking_id, reviewer_id)
);

CREATE INDEX idx_reviews_property ON public.reviews(property_id);
CREATE INDEX idx_reviews_reviewee ON public.reviews(reviewee_id);


-- ┌─────────────────────────────────────────────────────────────┐
-- │  7. ROW-LEVEL SECURITY (RLS) POLICIES                       │
-- │  Enforces RBAC at the database layer — not just UI           │
-- └─────────────────────────────────────────────────────────────┘

-- Enable RLS on all tables
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.escrow_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;

-- ── Users ──
-- Anyone can read public profiles
CREATE POLICY "Public profiles are viewable by everyone"
  ON public.users FOR SELECT
  USING (true);

-- Users can update their own profile
CREATE POLICY "Users can update own profile"
  ON public.users FOR UPDATE
  USING (auth.uid() = id);

-- ── Properties ──
-- Anyone can view approved properties
CREATE POLICY "Approved properties are public"
  ON public.properties FOR SELECT
  USING (status = 'approved' OR host_id = auth.uid());

-- Hosts can insert their own properties
CREATE POLICY "Hosts can create properties"
  ON public.properties FOR INSERT
  WITH CHECK (host_id = auth.uid());

-- Hosts can update their own properties
CREATE POLICY "Hosts can update own properties"
  ON public.properties FOR UPDATE
  USING (host_id = auth.uid());

-- ── Bookings ──
-- Students see their own bookings; hosts see bookings for their properties
CREATE POLICY "Users can view own bookings"
  ON public.bookings FOR SELECT
  USING (student_id = auth.uid() OR host_id = auth.uid());

-- Students can create bookings
CREATE POLICY "Students can create bookings"
  ON public.bookings FOR INSERT
  WITH CHECK (student_id = auth.uid());

-- Hosts can update booking status (accept/reject)
CREATE POLICY "Hosts can update booking status"
  ON public.bookings FOR UPDATE
  USING (host_id = auth.uid());

-- ── Escrow ──
-- Viewable by booking participants
CREATE POLICY "Escrow visible to booking parties"
  ON public.escrow_transactions FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_id
      AND (b.student_id = auth.uid() OR b.host_id = auth.uid())
    )
  );

-- ── Reviews ──
-- Public read
CREATE POLICY "Reviews are public"
  ON public.reviews FOR SELECT
  USING (true);

-- Reviewers can create reviews
CREATE POLICY "Users can create reviews"
  ON public.reviews FOR INSERT
  WITH CHECK (reviewer_id = auth.uid());


-- ┌─────────────────────────────────────────────────────────────┐
-- │  8. ADMIN OVERRIDE POLICIES                                 │
-- │  Admin role bypasses all RLS via service_role key            │
-- │  For dashboard queries, use supabase.rpc() or service key    │
-- └─────────────────────────────────────────────────────────────┘

-- Platform metrics aggregate function (called by admin dashboard)
CREATE OR REPLACE FUNCTION get_platform_metrics()
RETURNS JSON AS $$
DECLARE
  result JSON;
BEGIN
  SELECT json_build_object(
    'active_students', (SELECT COUNT(*) FROM public.users WHERE role = 'student'),
    'active_hosts', (SELECT COUNT(*) FROM public.users WHERE role = 'host'),
    'total_properties', (SELECT COUNT(*) FROM public.properties WHERE status = 'approved'),
    'occupied_rooms', (SELECT COUNT(*) FROM public.bookings WHERE status = 'active'),
    'occupancy_rate', COALESCE(
      ROUND(
        (SELECT COUNT(*)::NUMERIC FROM public.bookings WHERE status = 'active') /
        NULLIF((SELECT COUNT(*)::NUMERIC FROM public.properties WHERE status = 'approved'), 0) * 100
      , 0), 0
    ),
    'monthly_revenue', COALESCE((SELECT SUM(service_fee) FROM public.bookings WHERE status IN ('active', 'completed') AND created_at >= DATE_TRUNC('month', NOW())), 0),
    'escrow_balance', COALESCE((SELECT SUM(amount) FROM public.escrow_transactions WHERE status = 'held'), 0),
    'pending_approvals', (
      (SELECT COUNT(*) FROM public.users WHERE kyc_status = 'pending' AND role = 'host') +
      (SELECT COUNT(*) FROM public.properties WHERE status = 'pending')
    ),
    'platform_rating', COALESCE((SELECT ROUND(AVG(rating)::NUMERIC, 1) FROM public.reviews), 0),
    'total_bookings', (SELECT COUNT(*) FROM public.bookings),
    'active_bookings', (SELECT COUNT(*) FROM public.bookings WHERE status = 'active'),
    'disputes', (SELECT COUNT(*) FROM public.bookings WHERE status = 'disputed')
  ) INTO result;
  RETURN result;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;


-- ┌─────────────────────────────────────────────────────────────┐
-- │  9. AUTO-CREATE USER PROFILE ON SIGNUP                      │
-- │  Supabase Auth trigger → inserts into public.users           │
-- └─────────────────────────────────────────────────────────────┘
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.users (id, email, full_name, role)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', 'مستخدم جديد'),
    COALESCE((NEW.raw_user_meta_data->>'role')::user_role, 'student')
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();


-- ══════════════════════════════════════════════════════════════
--  ✅ Schema complete. 
--  Next steps:
--    1. Run this in Supabase SQL Editor
--    2. Copy Project URL + anon key → .env
--    3. The app's db.js auto-switches to live queries
-- ══════════════════════════════════════════════════════════════
