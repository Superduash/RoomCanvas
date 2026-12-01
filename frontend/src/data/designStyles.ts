export interface DesignStyleSpec {
  id: string;
  name: string;
  tagline: string;
  description: string;
  heroImage: string;
  galleryImages: string[];
  colors: { name: string; hex: string }[];
  materials: string[];
  furniture: string[];
  lighting: string;
  suitableRooms: string[];
  defaultPrompt: string;
  budgetTag: 'Budget' | 'Mid' | 'Premium';
}

export const DESIGN_STYLES: DesignStyleSpec[] = [
  {
    id: 'japandi',
    name: 'Japandi',
    tagline: 'Minimal · Natural wood · Warm neutral',
    description:
      'A blend of Japanese minimalism and Scandinavian warmth, focused on simplicity, natural materials, and calm, uncluttered spaces.',
    heroImage: '/styles/japandi.jpg',
    galleryImages: [],
    colors: [
      { name: 'Warm Chalk', hex: '#F3EFE7' },
      { name: 'Oatmeal Linen', hex: '#D8CFC2' },
      { name: 'Natural Oak', hex: '#B48A60' },
      { name: 'Charcoal Ink', hex: '#2E2D2B' },
    ],
    materials: ['White oak', 'Raw linen', 'Matte ceramic', 'Woven rattan'],
    furniture: [
      'Low-profile natural wood furniture',
      'Rice-paper floor lamp',
      'Natural linen fabrics & soft neutral throws',
      'Minimalist ceramic vessels & textured area rug',
    ],
    lighting: 'Soft, indirect warm lighting with paper lanterns, linen shades, and concealed cove glow.',
    suitableRooms: ['Living rooms', 'Bedrooms', 'Compact apartments', 'Reading nooks'],
    defaultPrompt: 'Redesign in a calm Japandi style with low-profile oak furniture, warm neutral linen, and soft indirect lighting.',
    budgetTag: 'Mid',
  },
  {
    id: 'scandinavian',
    name: 'Scandinavian',
    tagline: 'Bright · Functional · Cozy hygge',
    description:
      'Airy Nordic interiors combining pale woods, soft textiles, and functional everyday pieces to maximize natural light.',
    heroImage: '/styles/scandinavian.jpg',
    galleryImages: [],
    colors: [
      { name: 'Nordic White', hex: '#F7F7F5' },
      { name: 'Pale Ash', hex: '#D9CBB8' },
      { name: 'Sage Mist', hex: '#9CAF9C' },
      { name: 'Soft Slate', hex: '#6F7780' },
    ],
    materials: ['Ash & birch wood', 'Bouclé & wool', 'Matte painted plaster', 'Cotton'],
    furniture: [
      'Pale oak furniture',
      'Cream upholstered lounge chair',
      'Open peg shelving & indoor plants',
      'Woven wool rug & knit throws',
    ],
    lighting: 'Bright natural daylight paired with matte pendant lamps and warm bedside sconces.',
    suitableRooms: ['Living rooms', 'Bedrooms', 'Home offices', 'Dining areas'],
    defaultPrompt: 'Redesign in a bright Scandinavian style with pale ash wood, cozy bouclé seating, sage accents, and soft daylight.',
    budgetTag: 'Budget',
  },
  {
    id: 'modern_minimalist',
    name: 'Modern Minimalist',
    tagline: 'Clean lines · Architectural · Uncluttered',
    description:
      'Pure geometric forms, concealed storage, and a disciplined monochrome-plus-wood palette that highlights architecture.',
    heroImage: '/styles/modern_minimalist.jpg',
    galleryImages: [],
    colors: [
      { name: 'Gallery White', hex: '#F4F4F2' },
      { name: 'Warm Greige', hex: '#C7C2BA' },
      { name: 'Smoked Walnut', hex: '#5C4838' },
      { name: 'Matte Graphite', hex: '#232325' },
    ],
    materials: ['Microcement', 'Brushed aluminum', 'Smoked walnut', 'Smooth leather'],
    furniture: [
      'Low-profile neutral seating',
      'Simple wood or stone table',
      'Floating media console with hidden storage',
      'Floor-to-ceiling sheer curtains',
    ],
    lighting: 'Recessed architectural downlights, linear LED strips, and a single sculptural floor lamp.',
    suitableRooms: ['Living rooms', 'Studios', 'Bedrooms', 'Modern offices'],
    defaultPrompt: 'Redesign in a Modern Minimalist style with clean architectural lines, modular seating, concealed storage, and warm greige tones.',
    budgetTag: 'Mid',
  },
  {
    id: 'luxury_contemporary',
    name: 'Luxury Contemporary',
    tagline: 'Refined · Marble & brass · Plush',
    description:
      'Tailored silhouettes, rich stone veining, warm metallic accents, and layered ambient lighting for an elevated residence.',
    heroImage: '/styles/luxury_contemporary.jpg',
    galleryImages: [],
    colors: [
      { name: 'Alabaster', hex: '#F2EDE4' },
      { name: 'Taupe Velvet', hex: '#8F8275' },
      { name: 'Brushed Brass', hex: '#C29B61' },
      { name: 'Espresso', hex: '#2B211B' },
    ],
    materials: ['Calacatta marble', 'Brushed brass', 'Fluted walnut', 'Velvet & silk-blend'],
    furniture: [
      'Curved upholstered seating',
      'Sculptural stone-top table',
      'Fluted wood accent wall or credenza',
      'Oversized framed abstract artwork',
    ],
    lighting: 'Layered chandelier statement, warm cove lighting, and accent picture lights.',
    suitableRooms: ['Living rooms', 'Master bedrooms', 'Dining rooms', 'Suites'],
    defaultPrompt: 'Redesign in a Luxury Contemporary style with curved velvet seating, marble and brushed brass accents, fluted walnut, and warm layered lighting.',
    budgetTag: 'Premium',
  },
  {
    id: 'bohemian',
    name: 'Bohemian',
    tagline: 'Eclectic · Layered textiles · Botanical',
    description:
      'Relaxed, expressive spaces layered with woven textures, warm terracotta hues, vintage wood, and lush indoor greenery.',
    heroImage: '/styles/bohemian.jpg',
    galleryImages: [],
    colors: [
      { name: 'Warm Cream', hex: '#F5EBDC' },
      { name: 'Terracotta', hex: '#C66B4B' },
      { name: 'Ochre Gold', hex: '#D49A45' },
      { name: 'Olive Leaf', hex: '#5D7052' },
    ],
    materials: ['Jute & macramé', 'Rattan & cane', 'Distressed teak', 'Handwoven kilim'],
    furniture: [
      'Woven rattan accent chair',
      'Layered patterned rug',
      'Deep cushioned linen sofa with patterned pillows',
      'Trailing pothos & fiddle-leaf fig plants',
    ],
    lighting: 'Warm ambient glow from woven pendant shades, fairy/string accents, and brass floor lamps.',
    suitableRooms: ['Living rooms', 'Bedrooms', 'Sunrooms', 'Creative studios'],
    defaultPrompt: 'Redesign in a cozy Bohemian style with layered kilim rugs, rattan seating, terracotta cushions, and abundant indoor plants.',
    budgetTag: 'Budget',
  },
  {
    id: 'industrial',
    name: 'Industrial',
    tagline: 'Raw brick · Black steel · Loft character',
    description:
      'Urban loft aesthetic celebrating exposed structure, weathered timber, cognac leather, and matte black metalwork.',
    heroImage: '/styles/industrial.jpg',
    galleryImages: [],
    colors: [
      { name: 'Concrete Grey', hex: '#8A8D8F' },
      { name: 'Cognac Leather', hex: '#9E532F' },
      { name: 'Reclaimed Pine', hex: '#7A5B43' },
      { name: 'Matte Iron', hex: '#1E1F21' },
    ],
    materials: ['Exposed brick', 'Blackened steel', 'Reclaimed wood', 'Distressed leather'],
    furniture: [
      'Cognac leather seating',
      'Reclaimed wood and black steel table',
      'Open black steel bookshelf',
      'Vintage Persian-style faded rug',
    ],
    lighting: 'Edison-bulb cage pendants, articulating black wall sconces, and warm task lamps.',
    suitableRooms: ['Lofts', 'Living rooms', 'Home offices', 'Dens'],
    defaultPrompt: 'Redesign in an urban Industrial style with cognac leather seating, blackened steel shelving, reclaimed wood, and warm Edison pendant lighting.',
    budgetTag: 'Mid',
  },
  {
    id: 'indian_contemporary',
    name: 'Indian Contemporary',
    tagline: 'Teak warmth · Craft textiles · Modern ease',
    description:
      'Modern Indian living combining clean contemporary layouts with rich teakwood, brass accents, cane webbing, and handloom textiles.',
    heroImage: '/styles/indian_contemporary.jpg',
    galleryImages: [],
    colors: [
      { name: 'Ivory Lime', hex: '#F3EEE4' },
      { name: 'Burma Teak', hex: '#8D5B36' },
      { name: 'Indigo Block', hex: '#2E4766' },
      { name: 'Antique Brass', hex: '#B89146' },
    ],
    materials: ['Teakwood', 'Cane webbing', 'Handloom cotton', 'Kota & terrazzo'],
    furniture: [
      'Teak wood seating',
      'Brass-accented coffee table',
      'Neutral linen sofa with block-print cushions',
      'Dhurrie flatweave rug & indoor palms',
    ],
    lighting: 'Warm diffused ceiling coves paired with brass table lamps and cane pendant fixtures.',
    suitableRooms: ['Living rooms', 'Dining rooms', 'Bedrooms', 'Verandahs'],
    defaultPrompt: 'Redesign in an Indian Contemporary style with Burma teak and cane furniture, handloom cushions, brass accents, and warm ambient lighting.',
    budgetTag: 'Mid',
  },
  {
    id: 'traditional_indian_heritage',
    name: 'Traditional Indian Heritage',
    tagline: 'Carved wood · Rich silks · Timeless craft',
    description:
      'Ornate heritage warmth featuring carved rosewood, brass urlis, Pichwai/miniature art, and jewel-toned silks.',
    heroImage: '/styles/traditional_indian_heritage.jpg',
    galleryImages: [],
    colors: [
      { name: 'Sandstone', hex: '#E8D9C0' },
      { name: 'Deep Maroon', hex: '#6E2226' },
      { name: 'Royal Mustard', hex: '#C7922E' },
      { name: 'Rosewood', hex: '#47281D' },
    ],
    materials: ['Carved sheesham/rosewood', 'Raw silk', 'Hammered brass', 'Hand-knotted wool'],
    furniture: [
      'Intricately carved wooden seating',
      'Rich jewel-toned cushions',
      'Ornate jharokha-style mirror or framed art',
      'Hand-knotted traditional rug',
    ],
    lighting: 'Warm golden brass chandeliers, carved wooden floor lamps, and soft accent sconces.',
    suitableRooms: ['Formal living rooms', 'Dining rooms', 'Guest suites'],
    defaultPrompt: 'Redesign in a Traditional Indian Heritage style with carved rosewood furniture, jewel-toned silk cushions, hammered brass decor, and warm golden lighting.',
    budgetTag: 'Premium',
  },
  {
    id: 'mediterranean',
    name: 'Mediterranean',
    tagline: 'Limewash · Terracotta · Sunlit arches',
    description:
      'Sun-drenched coastal European warmth with textured plaster walls, arched forms, terracotta tiles, and wrought-iron details.',
    heroImage: '/styles/mediterranean.jpg',
    galleryImages: [],
    colors: [
      { name: 'Limewash Chalk', hex: '#F4EDE2' },
      { name: 'Sunbaked Clay', hex: '#C57B57' },
      { name: 'Olive Grove', hex: '#6E7A56' },
      { name: 'Aged Oak', hex: '#7C5D41' },
    ],
    materials: ['Textured limewash', 'Terracotta', 'Travertine stone', 'Wrought iron'],
    furniture: [
      'Linen-upholstered seating',
      'Weathered wood table',
      'Ceramic amphora vases & olive tree',
      'Woven sisal or flatweave rug',
    ],
    lighting: 'Sunlit airy feel complemented by wrought-iron sconces and warm linen-shaded lamps.',
    suitableRooms: ['Living rooms', 'Dining rooms', 'Bedrooms', 'Patio lounges'],
    defaultPrompt: 'Redesign in a sunlit Mediterranean style with limewash walls, slipcovered linen seating, travertine and terracotta accents, and an olive tree.',
    budgetTag: 'Mid',
  },
  {
    id: 'coastal',
    name: 'Coastal',
    tagline: 'Breezy · Seafoam & sand · Relaxed',
    description:
      'Light-filled seaside calm blending crisp whites, weathered driftwood, woven seagrass, and soft ocean blues.',
    heroImage: '/styles/coastal.jpg',
    galleryImages: [],
    colors: [
      { name: 'Sea Salt', hex: '#F6F7F5' },
      { name: 'Driftwood Sand', hex: '#D3C5B0' },
      { name: 'Seafoam Blue', hex: '#88AEB8' },
      { name: 'Deep Navy', hex: '#28425B' },
    ],
    materials: ['Whitewashed oak', 'Seagrass & jute', 'Washed cotton', 'Clear glass'],
    furniture: [
      'Light slipcovered seating',
      'Driftwood-tone coffee table',
      'Woven seagrass baskets & rattan accent chairs',
      'Striped or soft blue throw pillows',
    ],
    lighting: 'Abundant natural light with woven rope or glass pendant lamps and soft warm bulbs.',
    suitableRooms: ['Living rooms', 'Bedrooms', 'Sunrooms', 'Beach homes'],
    defaultPrompt: 'Redesign in a breezy Coastal style with white slipcovered seating, whitewashed oak, woven seagrass textures, and soft seafoam blue accents.',
    budgetTag: 'Budget',
  },
];

export function getDesignStyleById(styleId: string | undefined): DesignStyleSpec | undefined {
  if (!styleId) return undefined;
  return DESIGN_STYLES.find((s) => s.id === styleId);
}
