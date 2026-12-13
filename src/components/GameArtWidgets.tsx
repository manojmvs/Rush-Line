import type { ChassisId, TrackId } from '../types/game.ts';

export function CheckeredAccent({
  color = '#FFD014',
  className = '',
}: {
  color?: string;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 48 24"
      className={className}
      fill="none"
      aria-hidden="true"
    >
      <g transform="skewX(-18) translate(6, 0)">
        <rect x="0" y="2" width="8" height="7" fill={color} />
        <rect x="16" y="2" width="8" height="7" fill={color} />
        <rect x="32" y="2" width="8" height="7" fill={color} />
        <rect x="8" y="9" width="8" height="7" fill={color} />
        <rect x="24" y="9" width="8" height="7" fill={color} />
        <rect x="0" y="16" width="8" height="6" fill={color} opacity="0.65" />
        <rect x="16" y="16" width="8" height="6" fill={color} opacity="0.65" />
      </g>
    </svg>
  );
}

export function ApexLogo({ size = 'lg' }: { size?: 'md' | 'lg' }) {
  const isLg = size === 'lg';
  return (
    <div className="inline-flex flex-col items-center select-none pointer-events-none">
      {/* Top Row: Skewed Red RUSH plate + Checkered Flag */}
      <div className="flex items-center -mb-2 z-10">
        <div
          className={`bg-[#E5252B] -skew-x-14 shadow-[0_6px_20px_rgba(0,0,0,0.45)] ${
            isLg ? 'px-6 py-1.5 sm:px-8 sm:py-2' : 'px-4 py-1'
          }`}
        >
          <span
            className={`block skew-x-14 font-display italic font-black tracking-tight text-white leading-none drop-shadow ${
              isLg ? 'text-4xl sm:text-6xl' : 'text-2xl sm:text-3xl'
            }`}
          >
            RUSH
          </span>
        </div>
        <CheckeredAccent
          color="#FFFFFF"
          className={isLg ? 'w-14 h-9 sm:w-20 sm:h-12 -ml-1' : 'w-10 h-6 -ml-1'}
        />
      </div>

      {/* Bottom Row: Dark Navy LINE plate + Bold Yellow Speed Underline */}
      <div className="relative">
        <div
          className={`bg-[#101C30] border border-white/15 -skew-x-14 shadow-[0_10px_28px_rgba(0,0,0,0.55)] ${
            isLg ? 'px-9 py-1.5 sm:px-12 sm:py-2' : 'px-6 py-1'
          }`}
        >
          <span
            className={`block skew-x-14 font-display italic font-black tracking-wider text-white leading-none ${
              isLg ? 'text-3xl sm:text-5xl' : 'text-xl sm:text-2xl'
            }`}
          >
            LINE
          </span>
        </div>
        {/* Yellow Speed Slash */}
        <div
          className={`mx-auto -skew-x-18 bg-[#FFD014] shadow-[0_3px_12px_rgba(255,208,20,0.55)] ${
            isLg ? 'h-2 sm:h-2.5 w-[88%] -mt-0.5' : 'h-1.5 w-[86%] -mt-0.5'
          }`}
        />
      </div>
    </div>
  );
}

/**
 * Stylized low-poly angled car thumbnail matching the reference Garage & Select Race car strip.
 */
export function CarCardThumb({
  primaryColor,
  accentColor,
  chassisId,
  className = 'w-full h-14',
}: {
  primaryColor: string;
  accentColor: string;
  chassisId: ChassisId;
  className?: string;
}) {
  const isProto = chassisId === 'hyperion-proto' || chassisId === 'veloce-v12';
  const hasTallWing = chassisId !== 'vanguard-v8';

  return (
    <svg viewBox="0 0 140 72" className={className} fill="none" aria-hidden="true">
      {/* Soft ground shadow */}
      <ellipse cx="70" cy="61" rx="52" ry="7" fill="rgba(0,0,0,0.48)" />

      {/* Rear Wing */}
      {hasTallWing && (
        <g>
          <rect x="97" y="17" width="4" height="12" fill="#1E293B" />
          <rect x="115" y="18" width="4" height="11" fill="#1E293B" />
          <polygon points="88,15 126,17 123,22 86,20" fill={accentColor} />
          <polygon points="122,13 128,14 126,23 120,22" fill="#F8FAFC" />
        </g>
      )}

      {/* Main Car Body (Angled 3/4 Low-Poly Silhouette) */}
      <polygon
        points={
          isProto
            ? '18,45 30,33 56,31 96,29 121,34 123,49 102,55 42,56 16,51'
            : '17,44 26,33 55,31 98,28 122,33 123,49 101,55 40,56 15,50'
        }
        fill={primaryColor}
      />

      {/* Side Shadow Facet */}
      <polygon
        points="62,43 122,33 123,49 101,55 62,55"
        fill="rgba(0,0,0,0.22)"
      />

      {/* Hood Highlight Facet */}
      <polygon
        points="20,43 32,33 65,33 58,44"
        fill="rgba(255,255,255,0.16)"
      />

      {/* Racing Stripes on Hood & Roof */}
      <polygon points="35,43 44,33 50,33 41,43" fill={accentColor} opacity="0.92" />
      <polygon points="44,43 52,33 56,33 48,43" fill={accentColor} opacity="0.92" />

      {/* Cabin / Windshield */}
      <polygon
        points={
          isProto
            ? '47,33 61,21 92,21 104,31'
            : '45,33 56,20 93,20 105,31'
        }
        fill="#0F172A"
      />
      {/* Roof panel */}
      <polygon
        points={isProto ? '61,21 92,21 88,24 63,24' : '56,20 93,20 89,24 58,24'}
        fill={primaryColor}
      />
      {/* Side window tint */}
      <polygon points="78,22 93,22 101,31 76,32" fill="#1E293B" />

      {/* Front Splitter & Glowing Headlights */}
      <polygon points="15,50 61,54 61,58 14,53" fill="#0B1120" />
      <polygon points="19,44 30,45 29,49 18,48" fill="#FFFBEB" />
      <polygon points="44,46 57,47 56,51 43,50" fill="#FFFBEB" />

      {/* Front Wheel */}
      <ellipse cx="78" cy="52" rx="10" ry="12" fill="#111827" />
      <ellipse cx="79" cy="52" rx="6" ry="8" fill="#E2E8F0" />

      {/* Rear Wheel */}
      <ellipse cx="111" cy="46" rx="8" ry="10" fill="#111827" />
      <ellipse cx="112" cy="46" rx="4.8" ry="6.5" fill="#CBD5E1" />
    </svg>
  );
}

/**
 * Vibrant stylized low-poly alpine landscape thumbnails matching the Select Race track list!
 */
export function TrackCardArt({
  trackId,
  className = 'w-28 h-16',
}: {
  trackId: TrackId;
  className?: string;
}) {
  if (trackId === 'offroad-track') {
    return (
      <svg viewBox="0 0 120 68" className={className} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        {/* Sunlit woodland hillside backdrop */}
        <rect width="120" height="68" fill="#4C6B28" />
        {/* Warm golden sun glow top-left */}
        <circle cx="14" cy="8" r="24" fill="#FDE68A" opacity="0.22" />
        {/* Rolling forest canopy clusters */}
        <circle cx="12" cy="18" r="14" fill="#3B5C1E" />
        <circle cx="26" cy="12" r="11" fill="#6D8E2B" />
        <circle cx="62" cy="14" r="13" fill="#466A22" />
        <circle cx="96" cy="16" r="15" fill="#36541B" />
        <circle cx="108" cy="24" r="12" fill="#73942C" />
        <circle cx="16" cy="48" r="11" fill="#3B5C1E" />
        <circle cx="106" cy="54" r="12" fill="#466A22" />
        {/* Area 83 winding reddish-ochre dirt S-curves & hairpins */}
        <path
          d="M24,62 C12,56 14,42 32,38 C50,34 46,24 30,22 C18,20 22,8 42,10 C62,12 72,30 88,30 C104,30 100,14 82,14"
          stroke="#C88752"
          strokeWidth="11"
          strokeLinecap="round"
          fill="none"
        />
        <path
          d="M24,62 L92,62 C108,62 110,44 96,36"
          stroke="#C88752"
          strokeWidth="11"
          strokeLinecap="round"
          fill="none"
        />
        {/* Alternating Red & White tire barrier edges */}
        <path
          d="M24,62 C12,56 14,42 32,38 C50,34 46,24 30,22 C18,20 22,8 42,10 C62,12 72,30 88,30"
          stroke="#DC2626"
          strokeWidth="13.5"
          strokeDasharray="4 4"
          fill="none"
          opacity="0.88"
        />
        <path
          d="M24,62 C12,56 14,42 32,38 C50,34 46,24 30,22 C18,20 22,8 42,10 C62,12 72,30 88,30"
          stroke="#F8FAFC"
          strokeWidth="13.5"
          strokeDasharray="4 4"
          strokeDashoffset="4"
          fill="none"
          opacity="0.88"
        />
        {/* Inner ochre packed dirt surface over barrier stroke */}
        <path
          d="M24,62 C12,56 14,42 32,38 C50,34 46,24 30,22 C18,20 22,8 42,10 C62,12 72,30 88,30 C104,30 100,14 82,14"
          stroke="#C88752"
          strokeWidth="9.5"
          strokeLinecap="round"
          fill="none"
        />
        <path
          d="M24,62 L92,62 C108,62 110,44 96,36"
          stroke="#C88752"
          strokeWidth="9.5"
          strokeLinecap="round"
          fill="none"
        />
        {/* Dark tire rut centerline */}
        <path
          d="M24,62 L92,62 C108,62 110,44 96,36"
          stroke="#8C542B"
          strokeWidth="2.2"
          fill="none"
          opacity="0.65"
        />
        {/* Mid-infield sunlit broadleaf trees */}
        <circle cx="58" cy="44" r="9" fill="#5D8226" />
        <circle cx="64" cy="40" r="6" fill="#89A832" />
        {/* Iconic black & red START / FINISH rally arch */}
        <rect x="44" y="49" width="28" height="6" rx="1.5" fill="#111827" />
        <rect x="44" y="49" width="28" height="1.4" fill="#DC2626" />
        <rect x="44" y="54" width="3.5" height="10" fill="#111827" />
        <rect x="68.5" y="54" width="3.5" height="10" fill="#111827" />
        <rect x="49" y="51.3" width="18" height="1.8" fill="#F8FAFC" opacity="0.9" />
      </svg>
    );
  }

  if (trackId === 'hill-track') {
    return (
      <svg viewBox="0 0 120 68" className={className} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        {/* High Turquoise Srisailam Reservoir Lake at the top behind the dam */}
        <rect width="120" height="68" fill="#1F5624" />
        <path d="M0,0 L120,0 L120,16 L0,16 Z" fill="#4BB7CA" />
        {/* Far wooded Nallamala headlands framing the reservoir */}
        <path d="M0,0 L28,0 C26,7 18,12 0,14 Z" fill="#1B5022" />
        <path d="M90,0 L120,0 L120,15 C106,13 96,7 90,0 Z" fill="#235E28" />

        {/* Deep Krishna River Gorge flowing south between the two forested hills */}
        <path
          d="M36,18 L70,18 L66,42 L58,68 L28,68 L34,42 Z"
          fill="#227586"
        />
        {/* Exposed pebble/boulder riverbanks lining the gorge */}
        <path d="M66,28 L72,46 L63,68 L56,68 L62,45 Z" fill="#8C8078" opacity="0.82" />
        <path d="M34,26 L30,48 L24,68 L30,68 L35,46 Z" fill="#7D726A" opacity="0.72" />
        {/* Downstream white-water rapids streaks */}
        <path d="M48,34 C46,44 52,52 44,64" stroke="#E0F7FF" strokeWidth="1.6" strokeDasharray="4 4" fill="none" opacity="0.7" />
        <path d="M55,36 C54,48 48,56 52,66" stroke="#BAE6FD" strokeWidth="1.1" strokeDasharray="3 4" fill="none" opacity="0.6" />

        {/* Two Steep Lush Green Nallamala Hills (Left West Hill & Right East Hill) */}
        <path d="M0,14 L34,16 L28,68 L0,68 Z" fill="#215B25" />
        <path d="M72,16 L120,14 L120,68 L63,68 Z" fill="#286B29" />
        <circle cx="14" cy="36" r="14" fill="#2F7A2C" />
        <circle cx="94" cy="32" r="16" fill="#32832D" />
        <circle cx="108" cy="54" r="15" fill="#266826" />
        <circle cx="16" cy="58" r="13" fill="#1D5222" />

        {/* Monumental Srisailam Concrete Gravity Dam spanning straight across the gorge */}
        <rect x="24" y="13" width="60" height="7.5" fill="#B9B5AA" stroke="#64625A" strokeWidth="0.6" />
        {/* Rhythmic spillway piers */}
        <g fill="#7C796F">
          <rect x="33" y="14" width="1.8" height="6" />
          <rect x="40" y="14" width="1.8" height="6" />
          <rect x="47" y="14" width="1.8" height="6" />
          <rect x="54" y="14" width="1.8" height="6" />
          <rect x="61" y="14" width="1.8" height="6" />
          <rect x="68" y="14" width="1.8" height="6" />
        </g>

        {/* Roaring Open Spillway Waterfall & Luminous Billowing Mist Spray Cloud */}
        <path d="M46,16 L58,16 L62,28 L42,28 Z" fill="#FFFFFF" opacity="0.95" />
        <ellipse cx="52" cy="28" rx="15" ry="6.5" fill="#F0FBFF" opacity="0.88" />
        <ellipse cx="52" cy="26" rx="10" ry="4.5" fill="#FFFFFF" opacity="0.92" />

        {/* Two-Hill Srisailam Ghat & Dam Route: Outbound in front of Dam -> West Hill -> Return ON TOP OF DAM! */}
        <path
          d="M84,60 L84,48 C88,43 76,40 80,35 C82,32 76,34 68,36 L34,36 C24,36 20,44 22,52 C18,58 8,54 10,42 C12,30 14,19 24,15.5 L84,15.5 C98,15.5 106,24 102,34 C108,42 104,54 96,60 C92,63 84,63 84,60 Z"
          stroke="#FACC15"
          strokeWidth="5.4"
          strokeLinejoin="round"
          fill="none"
        />
        <path
          d="M84,60 L84,48 C88,43 76,40 80,35 C82,32 76,34 68,36 L34,36 C24,36 20,44 22,52 C18,58 8,54 10,42 C12,30 14,19 24,15.5 L84,15.5 C98,15.5 106,24 102,34 C108,42 104,54 96,60 C92,63 84,63 84,60 Z"
          stroke="#334155"
          strokeWidth="3.4"
          strokeLinejoin="round"
          fill="none"
        />
        <path
          d="M84,60 L84,48 C88,43 76,40 80,35 C82,32 76,34 68,36 L34,36 C24,36 20,44 22,52 C18,58 8,54 10,42 C12,30 14,19 24,15.5 L84,15.5 C98,15.5 106,24 102,34 C108,42 104,54 96,60 C92,63 84,63 84,60 Z"
          stroke="#F8FAFC"
          strokeWidth="0.7"
          strokeDasharray="2.5 2.5"
          fill="none"
          opacity="0.82"
        />

        {/* Start / Finish Gantry on East Hill heading toward Srisailam Dam */}
        <rect x="78" y="51" width="12" height="3.6" rx="0.8" fill="#7F1D1D" stroke="#0F172A" strokeWidth="0.8" />
      </svg>
    );
  }

  if (trackId === 'city-track') {
    return (
      <svg viewBox="0 0 120 68" className={className} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        {/* Bright hazy warm Indian afternoon sky */}
        <rect width="120" height="68" fill="#F2EFE6" />
        <rect x="0" y="0" width="120" height="24" fill="#E5E0D2" opacity="0.65" />
        {/* Crisscrossing overhead utility wires & sparse festive pennant */}
        <path d="M18,2 Q58,10 104,3" stroke="#3F3F46" strokeWidth="0.6" fill="none" />
        <path d="M28,6 Q62,15 96,7" stroke="#52525B" strokeWidth="0.5" fill="none" />
        <line x1="60" y1="6" x2="72" y2="28" stroke="#71717A" strokeWidth="0.4" opacity="0.7" />
        <polygon points="88,5 91,4 90,7" fill="#D97706" />
        <polygon points="93,4 96,3.5 95,6.5" fill="#16A34A" />

        {/* Left staggered flat-parapet weathered Indian bazaar buildings */}
        <rect x="0" y="4" width="22" height="44" fill="#C9BEB0" />
        <rect x="0" y="4" width="4" height="44" fill="#6D4B4B" />
        <rect x="13" y="10" width="9" height="22" fill="#C66D42" />
        <rect x="22" y="8" width="14" height="39" fill="#DFC99B" />
        <rect x="34" y="14" width="12" height="33" fill="#B4B8B4" />
        <rect x="44" y="23" width="9" height="24" fill="#9E9E95" />
        {/* Left side ground-floor shutters & awning */}
        <rect x="3" y="34" width="18" height="14" fill="#5C5852" />
        <polygon points="18,37 28,37 31,42 20,42" fill="#E6D8C5" />

        {/* Right staggered flat-parapet crimson, cream & ochre commercial buildings */}
        <rect x="102" y="0" width="18" height="48" fill="#9F2B35" />
        <rect x="89" y="8" width="14" height="40" fill="#D6BA8A" />
        <rect x="78" y="17" width="12" height="30" fill="#B99665" />
        <rect x="69" y="23" width="10" height="24" fill="#C48F58" />
        <rect x="62" y="29" width="8" height="18" fill="#B47272" />

        {/* Iconic tall projecting vertical bazaar signboards on right */}
        {/* Black & gold KENVI vertical sign */}
        <rect x="104" y="5" width="9" height="20" fill="#18181B" stroke="#D4AF37" strokeWidth="0.6" />
        <line x1="108.5" y1="8" x2="108.5" y2="22" stroke="#E5C158" strokeWidth="2.2" strokeDasharray="2 1.4" />
        {/* Royal blue & yellow Shivam Art vertical sign */}
        <rect x="97" y="11" width="6.5" height="16" fill="#1D4ED8" />
        <line x1="100.2" y1="13" x2="100.2" y2="25" stroke="#FACC15" strokeWidth="1.8" strokeDasharray="1.8 1.2" />
        {/* White & red shop signboard */}
        <rect x="91" y="24" width="7.5" height="10" fill="#F8FAFC" stroke="#94A3B8" strokeWidth="0.4" />
        <line x1="94.7" y1="26" x2="94.7" y2="32.5" stroke="#DC2626" strokeWidth="2.2" strokeDasharray="1.6 1" />
        {/* Cream vertical Hinglaj sign further down */}
        <rect x="75" y="26" width="4.5" height="11" fill="#F5E6B8" stroke="#92400E" strokeWidth="0.4" />

        {/* Dusty concrete sidewalks & weathered curbs */}
        <polygon points="0,68 18,68 48,44 38,44" fill="#B7AEA0" />
        <polygon points="102,68 120,68 82,44 72,44" fill="#B7AEA0" />

        {/* Weathered dusty grey-beige asphalt road */}
        <polygon points="14,68 46,44 74,44 106,68" fill="#8B847B" />
        <polygon points="36,68 53,44 67,44 84,68" fill="#9E978D" opacity="0.45" />

        {/* Foreground worn zebra crosswalk stripes */}
        <polygon points="22,63 32,63 36,57 27,57" fill="#D8D2C6" opacity="0.82" />
        <polygon points="39,63 49,63 51,57 42,57" fill="#D8D2C6" opacity="0.82" />
        <polygon points="55,63 65,63 65,57 55,57" fill="#D8D2C6" opacity="0.82" />
        <polygon points="71,63 81,63 78,57 69,57" fill="#D8D2C6" opacity="0.82" />
        <polygon points="87,63 97,63 92,57 83,57" fill="#D8D2C6" opacity="0.82" />

        {/* Iconic foreground left A.M.C. municipal pole signboard */}
        <rect x="9.5" y="45" width="1.6" height="14" fill="#27272A" />
        <rect x="2" y="34" width="16" height="11.5" fill="#E5E7EB" stroke="#1D4ED8" strokeWidth="0.7" />
        <circle cx="10" cy="38" r="2.2" fill="none" stroke="#334155" strokeWidth="0.6" />
        <line x1="5" y1="42.8" x2="15" y2="42.8" stroke="#1E3A8A" strokeWidth="1.2" />

        {/* Mid-street white utility SUV & green-and-yellow Indian auto-rickshaw */}
        <rect x="53" y="43.5" width="6.5" height="4.8" rx="0.6" fill="#E7E5E4" stroke="#44403C" strokeWidth="0.4" />
        <circle cx="56.2" cy="46.3" r="1.2" fill="#27272A" />
        {/* Auto-rickshaw (yellow canopy + dark green body) */}
        <rect x="65" y="44.2" width="4.8" height="2" rx="0.5" fill="#FACC15" />
        <rect x="65" y="46.1" width="4.8" height="2.4" fill="#15803D" />
        <circle cx="66" cy="48.5" r="0.7" fill="#18181B" />
        <circle cx="68.8" cy="48.5" r="0.7" fill="#18181B" />

        {/* Parked commuter motorcycle silhouette on right curb */}
        <circle cx="91" cy="54.2" r="2.2" fill="none" stroke="#18181B" strokeWidth="1.1" />
        <circle cx="101.5" cy="54.2" r="2.2" fill="none" stroke="#18181B" strokeWidth="1.1" />
        <path d="M91,54 L95,50 L100,50.5 L101.5,54" stroke="#1F2937" strokeWidth="1.4" fill="none" />
        <rect x="94.5" y="49.5" width="4.5" height="2" rx="0.6" fill="#374151" />
      </svg>
    );
  }

  return null;
}
