import { offer, qualifiedAction } from './offer';

const verified = (lang: 'en' | 'ar', words: string[]) => {
  const o = offer[lang];
  const action = qualifiedAction(lang);
  return {
    label: o.system.label,
    title: o.system.title,
    steps: o.system.steps.map((st, i) => ({ word: words[i], t: st.t, d: typeof st.d === 'function' ? st.d(action) : st.d })),
    outcomeLabel: o.guarantee.defLabel,
    outcome: o.guarantee.def(action),
  };
};

export const brands = [
  { name: 'MD Decor', en: 'Interior Design', ar: 'تصميم داخلي' },
  { name: 'Interiofy Dubai', en: 'Architect & Design', ar: 'عمارة وتصميم' },
  { name: 'ASAS Contracting LLC', en: 'Building & Interiors', ar: 'بناء وتشطيبات' },
  { name: 'Zero Degree Interior', en: 'Interior Design', ar: 'تصميم داخلي' },
  { name: 'Ahmed Fikry Designs', en: 'Interior Design', ar: 'تصميم داخلي' },
  { name: 'Dewan Architects + Engineers', en: 'Architecture & Engineering', ar: 'عمارة وهندسة' },
  { name: 'AimsHome', en: 'Renovation', ar: 'ترميم' },
  { name: 'Zaitona Technical Services', en: 'Technical Services', ar: 'خدمات فنية' },
  { name: 'Al Layiq Contracting', en: 'General Contracting', ar: 'مقاولات عامة' },
  { name: 'Moonwest Technical Services', en: 'Technical Services', ar: 'خدمات فنية' },
  { name: 'Perfect Creations Interiors', en: 'Interior Design', ar: 'تصميم داخلي' },
  { name: 'A to Z Interior Design', en: 'Interior Design', ar: 'تصميم داخلي' },
  { name: 'Sisters Interior', en: 'Interior Design', ar: 'تصميم داخلي' },
  { name: 'Hox Interiors', en: 'Interior Design', ar: 'تصميم داخلي' },
  { name: 'Fatima Alansari Design', en: 'Design & Execution', ar: 'تصميم وتنفيذ' },
  { name: 'Luna Interiors', en: 'Interior Design', ar: 'تصميم داخلي' },
];

export const AUDIO_SRC =
  'https://base44.app/api/apps/6a3e770029760b0b6cfce316/files/mp/public/6a3e770029760b0b6cfce316/3ee6196fa_ecdf9edde_VideoTestimonial-BustanAlezzLandscapingSharjah.mp3';

export const videos = [
  { id: 'guhev55fj3', aspect: '2.142857142857143' },
  { id: '0f586hyn4f', aspect: '2.2222222222222223' },
  { id: 's6icepjboh', aspect: '1.5384615384615385' },
  { id: '9hkhp8agvo', aspect: '2.2222222222222223' },
];

const en = {
  meta: {
    title: 'RizcoReach | Meta Ads Agency in Dubai',
    description:
      'Meta Ads agency in Dubai. Facebook and Instagram campaigns that bring UAE businesses qualified leads, not likes. No setup fee, one flat monthly rate.',
  },
  hero: {
    label: 'Meta Ads Agency · Dubai, UAE',
    title: ['Meta ads that', 'bring <em>buyers</em>,', 'not browsers.'],
    sub: 'We run your Facebook and Instagram ads, then our appointment setters check and call every lead within minutes. Only genuine, ready-to-book leads reach you.',
    primary: 'Get more leads',
    secondary: 'Forecast your leads',
    secondaryHref: '/tools/meta-ads-calculator',
    secondaryIcon: 'target',
    points: ['No setup fee', 'Every lead called within minutes', '14-Day Qualified Lead Guarantee'],
    stats: [
      { value: '200', suffix: '+', label: 'Businesses served' },
      { value: '4.9', suffix: '★', label: 'Rated on Google' },
      { value: '5', suffix: '+', label: 'Years in the UAE' },
      { value: '5', suffix: 'M+', label: 'AED invested in paid media' },
    ],
    scroll: 'Scroll',
  },
  marquee: 'Brands we’ve worked with',
  manifesto: {
    label: 'The problem',
    text: 'Most ads in Dubai burn money on likes, clicks and people who never pick up the phone. Boosted posts. No real offer. Lead forms that let anyone through. Your ads should bring you buyers who are ready to talk, every single week. That is exactly what we run.',
  },
  services: {
    label: 'Services',
    title: 'Three disciplines.<br/><em>One growth engine.</em>',
    sub: 'Meta ads that bring in leads this month, a website that turns them into customers, and SEO that compounds over time. Everything you need to grow, in one place.',
    items: [
      {
        key: 'ads',
        tag: 'The flagship',
        name: 'Meta Ads',
        desc: 'Facebook and Instagram campaigns plus appointment setters who check and call every lead within minutes, so you only speak to people who are ready to book.',
        bullets: ['Lead generation campaigns', 'New creative every week', 'Every lead checked and called', '14-Day Qualified Lead Guarantee'],
        cta: 'Explore Meta Ads',
        href: '/services/meta-ads',
      },
      {
        key: 'web',
        tag: 'Turn clicks into customers',
        name: 'Website Development',
        desc: 'Beautiful, high-performing websites that don’t just look stunning, they convert visitors into customers. Custom-built by our engineers, lightning-fast, and designed to grow your business.',
        bullets: ['Custom design & development', 'Mobile-first & lightning-fast', 'Built to convert visitors to enquiries', 'Redesigns of existing websites'],
        cta: 'Explore website development',
        href: '/services/website-development',
      },
      {
        key: 'seo',
        tag: 'Compounding growth',
        name: 'Search Engine Optimisation',
        desc: 'Your customers are already searching Google for what you do. We make sure they find you, not your competitors, with the rankings that bring in steady, high-intent enquiries month after month.',
        bullets: ['Technical & on-page SEO', 'Local SEO & Google Business Profile', 'Keyword research & content', 'Clear ranking & traffic reporting'],
        cta: 'Explore SEO',
        href: '/services/seo',
      },
    ],
  },
  pillars: {
    label: 'Why most ads fail',
    title: 'Running ads<br/>is <em>not</em> enough.',
    sub: 'Clicks are easy to buy. Qualified leads are not. Here is how we run campaigns that bring in customers.',
    items: [
      {
        t: 'An offer worth stopping for',
        d: 'Most ads say “we do interiors” and hope for the best. We build an offer around what your customers actually want, with a reason to act now, so the right people stop scrolling and enquire.',
      },
      {
        t: 'Every lead called while it’s hot',
        d: 'Someone who enquires is ready to talk now. Leave it a few hours and they have often moved on to the next company. Our setters call every genuine lead within minutes.',
      },
      {
        t: 'Fresh creative, every week',
        d: 'Ads wear out fast in Dubai. We refresh the creative weekly and move budget to whatever brings qualified leads, so results don’t fade after the first month.',
      },
    ],
  },
  method: verified('en', ['Verify', 'Call', 'Deliver']),
  results: {
    label: 'Client results',
    title: 'Let the results<br/><em>do the talking.</em>',
    sub: 'Real results from real businesses across Dubai and the UAE. No fluff, just booked jobs and revenue.',
    highlights: [
      { value: '80', suffix: '+', label: 'Qualified leads per month', who: 'Zero Degree Interior' },
      { value: '3', suffix: '×', label: 'Monthly revenue in under 90 days', who: 'Luna Interiors' },
      { value: '100', suffix: '+', label: 'Inquiries for a landscaping brand', who: 'Meta Ads campaign' },
      { value: '60', suffix: '+', label: 'Flooring projects won from 100 leads', who: 'Meta Ads campaign' },
    ],
    testimonials: [
      { industry: 'Interior Design', quote: 'Within 3 weeks we had more inquiries than we could handle. We had to hire two more staff just to manage the volume.', name: 'Maria', company: 'Zero Degree Interior LLC', metric: '80+ qualified leads per month' },
      { industry: 'Landscaping', quote: 'People started recognizing our brand and calling us directly. That never happened before RizcoReach came along.', name: 'Rahat', company: 'Zaitona Landscaping LLC', metric: 'Became the leading landscaping brand in Dubai' },
      { industry: 'Interior Design & Fit-Out', quote: 'The quality of leads is incredible. These are homeowners who are ready to book, not just browsing around.', name: 'Samah', company: 'Interiofy Spaces LLC', metric: 'Booked out 6 weeks in advance' },
      { industry: 'Luxury Interiors', quote: 'We went from slow months to a full project pipeline. The Meta ads RizcoReach runs are truly a different level.', name: 'Ambria', company: 'Luna Interiors', metric: '3× monthly revenue in under 90 days' },
      { industry: 'IT & Software', quote: 'We went from cold outreach to a steady inbound pipeline. The quality of B2B leads is night and day compared to what we were getting before.', name: 'Omar', company: 'NexusTech Solutions LLC', metric: '35+ qualified B2B leads per month' },
      { industry: 'Healthcare & Clinics', quote: 'Our appointment calendar is finally full with the right kind of patients. RizcoReach understood our practice and targeted exactly who we needed.', name: 'Dr. Sara', company: 'Elite Aesthetic Clinic LLC', metric: '60+ patient bookings per month' },
      { industry: 'Fitness & Pilates', quote: 'Our trial-to-membership conversion doubled. RizcoReach built a funnel that brings in people who are actually ready to commit, not just browsing.', name: 'Layla', company: 'CorePilates Studio LLC', metric: '50+ new member signups in 90 days' },
      { industry: 'Corporate Services', quote: 'We were spending on ads with zero ROI. RizcoReach rebuilt our entire funnel and within 3 months we had a predictable pipeline of corporate clients.', name: 'Ahmed', company: 'Prime Advisory LLC', metric: '20+ corporate client enquiries per month' },
    ],
    audio: {
      label: 'Client testimonial',
      title: 'Hear it from our clients.',
      name: 'Mohd Al Battrawi',
      company: 'Bustan Al-Ezz Landscaping · Sharjah, UAE',
      deliveredLabel: 'What we delivered',
      delivered: ['Consistent qualified leads every month', 'Full Meta Ads setup and management', 'Scroll-stopping creative production', 'Real growth, not just clicks'],
      quote: 'One of the leads we got through our Instagram and Facebook ads decided to work with us. Let’s keep getting more leads and more clients.',
      listen: 'Listen to the testimonial',
    },
  },
  cases: {
    label: 'Meta Ads · Case studies',
    title: 'Need leads now?<br/><em>Watch our campaigns in action.</em>',
    sub: 'Real Meta Ads campaigns and lead centres we’ve run for home improvement businesses across the UAE. The structure, the creative and the numbers.',
    items: [
      { tag: 'Landscaping · Campaign', t: 'How we generated 100+ inquiries for a Dubai landscaping business', d: 'The exact Meta Ads structure, creatives and targeting that turned ad spend into a flood of qualified leads.', stats: [{ v: '100+', l: 'Total inquiries' }, { v: '50+', l: 'Qualified leads' }, { v: '75k+', l: 'AED revenue pipeline' }] },
      { tag: 'Landscaping · Lead centre', t: 'Inside the Meta lead centre that kept this landscaper fully booked', d: 'How we capture, qualify and deliver homeowner leads in real time, so our client never chases a cold contact again.', stats: [{ v: '100+', l: 'Total inquiries' }, { v: '50+', l: 'Qualified leads' }] },
      { tag: 'Flooring · Campaign', t: '100 leads for a UAE flooring business: the exact campaign', d: 'A system that generated 100 qualified leads, with over 60 of them converting into successful flooring projects.', stats: [{ v: '100', l: 'Leads generated' }, { v: '60+', l: 'Successful projects' }] },
      { tag: 'Flooring · Lead centre', t: 'Inside the lead centre behind 60+ successful flooring projects', d: 'The structure that captures, qualifies and delivers homeowner leads straight to the team. No cold outreach, no wasted follow-ups.', stats: [{ v: '100', l: 'Leads generated' }, { v: '60+', l: 'Successful projects' }] },
    ],
    play: 'Play case study',
    cta: 'Get more leads',
  },
  tools: {
    label: 'Free growth tools',
    title: 'Useful before<br/><em>you even call us.</em>',
    sub: 'Start with the Meta Ads calculator: see how many leads your budget could bring in. The rest are here if you need them.',
    items: [
      { key: 'ads', t: 'Meta Ads Calculator', d: 'Forecast leads, cost per lead and ROAS from your budget.', href: '/tools/meta-ads-calculator', icon: 'target', cta: 'Forecast' },
      { key: 'audit', t: 'Website Audit', d: 'Instant SEO, speed and conversion check for any URL.', href: '/tools/website-audit', icon: 'gauge', cta: 'Run audit' },
      { key: 'seo', t: 'SEO Revenue Calculator', d: 'See what ranking on page one is worth to your business.', href: '/tools/seo-calculator', icon: 'trending', cta: 'Calculate' },
      { key: 'est', t: 'Website Project Estimator', d: 'Scope pages, features and timeline for your new website.', href: '/tools/website-estimator', icon: 'sliders', cta: 'Plan my site' },
    ],
  },
  industries: {
    label: 'Industries we serve',
    title: 'Where our strategy<br/><em>has delivered.</em>',
    sub: 'We go deep in specific verticals, and that is exactly why we get results.',
    view: 'View',
  },
  about: {
    label: 'About RizcoReach',
    title: 'Built in Dubai.<br/><em>Built for leads.</em>',
    paras: [
      'RizcoReach is a Dubai-based Meta Ads agency. We run Facebook and Instagram campaigns for ambitious SMEs across the UAE, from the offer and the creative to the lead centre that qualifies every enquiry. We’ve invested over AED 5M in paid media across Dubai and the GCC, so we know what converts in this market.',
      'We have worked with construction firms, interior designers, IT companies, clinics, fitness studios, corporate service providers and many more. The pattern is always the same: a great business without a steady flow of new customers. When it helps the ads convert, we also build the website and the SEO behind them.',
    ],
    tags: ['Dubai based', 'Meta Ads specialists', 'Facebook & Instagram', 'Lead generation', 'SME growth', 'Websites & SEO', 'UAE & GCC', '5+ years experience'],
    officeLabel: 'Studio',
    office: 'Dubai, United Arab Emirates',
  },
  process: {
    label: 'How it works',
    title: 'Simple start.<br/><em>Serious results.</em>',
    sub: 'Getting started takes 15 minutes. From there, we handle the offer, the creative, the launch and the optimisation.',
    steps: [
      { t: 'Tell us about your business', d: 'A short form that takes about a minute.' },
      { t: 'Pick a time for your call', d: 'Choose a 30-minute slot that suits you, straight after the form. No pitch, no pressure. Just finding out if we’re the right fit.' },
      { t: 'Campaign plan', d: 'We look at your market, your offer and what your competitors are running, then map the angle, the creative and the lead form, at one flat monthly rate.' },
      { t: 'Launch and scale', d: 'Campaigns go live with tracking in place and leads go straight to your team. We refresh the creative weekly and scale what works.' },
    ],
  },
  notfit: {
    label: 'Honesty first',
    title: 'Where we are <em>not</em><br/>the right fit.',
    sub: 'We would rather say this upfront than waste your time or ours.',
    items: [
      { t: 'Large corporates', d: 'We work with SMEs and founder-led businesses, not large corporates with committee decisions.' },
      { t: 'Boost-button budgets', d: 'If you want someone to press “boost post” for the lowest fee possible, we are not aligned. We run ads as a sales system.' },
      { t: 'Overnight miracles', d: 'The first weeks of any campaign are about learning what converts. Anyone promising a flood of sales on day one is selling you something risky.' },
      { t: 'Weak underlying service', d: 'More leads will not fix a weak service, they will expose it faster.' },
      { t: 'Nobody to follow up', d: 'If no one in your team can reply to leads quickly and close them, more ads just create frustration.' },
      { t: 'No capacity to deliver', d: 'If you cannot handle more work right now, wait until you can. We scale what is already working.' },
    ],
  },
  faq: {
    label: 'FAQ',
    title: 'Questions we get<br/><em>all the time.</em>',
    more: 'Still have a question?',
    moreCta: 'Ask us directly',
    items: [
      { q: 'What industries do you work with?', a: 'Ambitious SMEs across construction and home improvement, IT and software, healthcare and clinics, fitness and pilates, corporate services and accounting, landscaping, permanent makeup and aesthetics, and professional B2B services. If you are a growing UAE business that needs more qualified leads, we can likely help.' },
      { q: 'Why Meta ads?', a: 'Your customers spend hours a day on Facebook and Instagram. Meta’s targeting puts your offer in front of the exact people and areas that buy from you, and its lead forms let them enquire in a couple of taps. For local, visual and high-ticket services in the UAE, it is the fastest way to a steady flow of leads.' },
      { q: 'What counts as a qualified lead?', a: 'Someone with a real intent to go ahead, a budget that matches what they are asking for, and a site visit or appointment agreed for tomorrow or the day after. For a fit-out company that means a site visit; for a salon or clinic, a booked appointment.' },
      { q: 'How fast do you call my leads?', a: 'Within minutes, usually 5 to 6. First we run a quick background check on the lead with AI tools and platforms like LinkedIn, then our appointment setters call or WhatsApp them to confirm their project, budget and timing.' },
      { q: 'How do I receive the leads?', a: 'On WhatsApp or by email, whichever you prefer. You only get the people who passed the check and the call.' },
      { q: 'How quickly will I see leads?', a: 'Campaigns can start bringing in enquiries soon after launch. The first weeks are about learning what converts, and from there we optimise weekly toward qualified leads. If you don’t get a qualified lead in your first 14 days, we refund our fee in full.' },
      { q: 'How much does it cost?', a: 'One flat monthly rate, with no setup fee and no lock-in contract. Your ad budget is separate from our fee. The rate depends on your market and goals, and we confirm it on our first call before any work begins.' },
      { q: 'Do I need a website?', a: 'No. Meta lead forms let people enquire without leaving Facebook or Instagram. If a website would help your ads convert, we can build one too.' },
      { q: 'Do you create the ads?', a: 'Yes. Strategy, copy and creative production are all part of the service, with new creative every week to keep performance strong.' },
      { q: 'What does onboarding look like?', a: 'After our strategy call we agree your offer, collect your brand assets and set up your ad account, tracking and lead forms. You approve the ads before anything goes live. Then we launch and report on leads, cost per lead and what turned into revenue.' },
      { q: 'Do you still build websites and do SEO?', a: 'Yes. Many clients pair their ads with a website built to convert, and SEO that keeps bringing in enquiries over time. We build fast, custom, mobile-first websites in English and Arabic.' },
    ],
  },
};

const ar: typeof en = {
  meta: {
    title: 'RizcoReach | وكالة إعلانات ميتا في دبي',
    description:
      'وكالة إعلانات ميتا في دبي. حملات فيسبوك وإنستغرام تجلب للشركات في الإمارات عملاء مؤهَّلين، لا إعجابات. بدون رسوم إعداد، وسعر شهري ثابت.',
  },
  hero: {
    label: 'وكالة إعلانات ميتا · دبي، الإمارات',
    title: ['إعلانات ميتا', 'تجلب <em>مشترين،</em>', 'لا متصفّحين.'],
    sub: 'ندير إعلاناتك على فيسبوك وإنستغرام، ثم يفحص منسّقو المواعيد لدينا كل عميل ويتصلون به خلال دقائق. لا يصلك إلا العملاء الحقيقيون الجاهزون للحجز.',
    primary: 'احصل على عملاء أكثر',
    secondary: 'توقّع عدد عملائك',
    secondaryHref: '/tools/meta-ads-calculator',
    secondaryIcon: 'target',
    points: ['بدون رسوم إعداد', 'اتصال بكل عميل خلال دقائق', 'ضمان العميل المؤهَّل خلال 14 يوماً'],
    stats: [
      { value: '200', suffix: '+', label: 'عميل خدمناه' },
      { value: '4.9', suffix: '★', label: 'تقييمنا على جوجل' },
      { value: '5', suffix: '+', label: 'سنوات في الإمارات' },
      { value: '5', suffix: 'M+', label: 'درهم استثمرناها في الإعلانات' },
    ],
    scroll: 'مرّر',
  },
  marquee: 'علامات تجارية عملنا معها',
  manifesto: {
    label: 'المشكلة',
    text: 'معظم الإعلانات في دبي تحرق المال على إعجابات ونقرات وأشخاص لا يردّون على الهاتف أبداً. منشورات مموّلة بلا عرض حقيقي، ونماذج طلب تقبل أي أحد. يجب أن تجلب لك إعلاناتك مشترين جاهزين للحديث، كل أسبوع. وهذا تحديداً ما نديره.',
  },
  services: {
    label: 'الخدمات',
    title: 'ثلاث تخصّصات.<br/><em>محرّك نموّ واحد.</em>',
    sub: 'إعلانات ميتا تجلب الطلبات هذا الشهر، وموقع يحوّلها إلى عملاء، وسيو يتراكم مع الوقت. كل ما تحتاجه للنمو في مكان واحد.',
    items: [
      {
        key: 'ads',
        tag: 'خدمتنا الرئيسية',
        name: 'إعلانات ميتا',
        desc: 'حملات فيسبوك وإنستغرام مع منسّقي مواعيد يفحصون كل عميل ويتصلون به خلال دقائق، فلا تتحدّث إلا مع من هم جاهزون للحجز.',
        bullets: ['حملات استقطاب العملاء', 'تصاميم جديدة كل أسبوع', 'فحص كل عميل والاتصال به', 'ضمان العميل المؤهَّل خلال 14 يوماً'],
        cta: 'اكتشف إعلانات ميتا',
        href: '/services/meta-ads',
      },
      {
        key: 'web',
        tag: 'حوّل النقرات إلى عملاء',
        name: 'تطوير المواقع الإلكترونية',
        desc: 'مواقع جميلة وعالية الأداء لا تكتفي بالمظهر المبهر، بل تحوّل الزوار إلى عملاء. يبنيها مهندسونا خصيصاً لك، فائقة السرعة ومصمّمة لتنمية أعمالك.',
        bullets: ['تصميم وتطوير مخصّص', 'للجوال أولاً وبسرعة فائقة', 'مبني لتحويل الزوار إلى طلبات', 'إعادة تصميم المواقع الحالية'],
        cta: 'اكتشف تطوير المواقع',
        href: '/services/website-development',
      },
      {
        key: 'seo',
        tag: 'نموّ متراكم',
        name: 'تحسين محركات البحث',
        desc: 'عملاؤك يبحثون على جوجل عمّا تقدّمه الآن. نتأكد أنهم يجدونك أنت لا منافسيك، بترتيب يجلب طلبات ثابتة عالية النية شهراً بعد شهر.',
        bullets: ['تحسين تقني وداخلي للصفحات', 'السيو المحلي وملف جوجل التجاري', 'بحث الكلمات المفتاحية والمحتوى', 'تقارير واضحة للترتيب والزيارات'],
        cta: 'اكتشف خدمة السيو',
        href: '/services/seo',
      },
    ],
  },
  pillars: {
    label: 'لماذا تفشل معظم الإعلانات',
    title: 'تشغيل الإعلانات<br/><em>لا يكفي.</em>',
    sub: 'شراء النقرات سهل، أما العملاء المؤهَّلون فلا. هكذا ندير حملات تجلب عملاء حقيقيين.',
    items: [
      {
        t: 'عرض يستحق التوقّف عنده',
        d: 'معظم الإعلانات تقول "نحن نصمّم الديكور" وتنتظر. نبني عرضاً حول ما يريده عملاؤك فعلاً، مع سبب للتحرّك الآن، فيتوقّف الأشخاص المناسبون عن التمرير ويتواصلون.',
      },
      {
        t: 'اتصال بكل عميل وهو متحمّس',
        d: 'من يتواصل معك جاهز للحديث الآن. اتركه بضع ساعات وغالباً ما ينتقل إلى الشركة التالية. فريقنا يتصل بكل عميل حقيقي خلال دقائق.',
      },
      {
        t: 'تصاميم جديدة كل أسبوع',
        d: 'الإعلانات تستهلك نفسها بسرعة في دبي. نجدّد التصاميم أسبوعياً وننقل الميزانية إلى ما يجلب عملاء مؤهَّلين، فلا تتراجع النتائج بعد الشهر الأول.',
      },
    ],
  },
  method: verified('ar', ['التحقّق', 'الاتصال', 'التسليم']),
  results: {
    label: 'نتائج العملاء',
    title: 'دع النتائج<br/><em>تتحدث عنّا.</em>',
    sub: 'نتائج حقيقية لشركات حقيقية في دبي والإمارات. بلا مبالغة، مجرد مشاريع محجوزة وإيرادات.',
    highlights: [
      { value: '80', suffix: '+', label: 'عميل مؤهَّل شهرياً', who: 'Zero Degree Interior' },
      { value: '3', suffix: '×', label: 'الإيرادات الشهرية خلال أقل من 90 يوماً', who: 'Luna Interiors' },
      { value: '100', suffix: '+', label: 'استفسار لعلامة تنسيق حدائق', who: 'حملة إعلانات ميتا' },
      { value: '60', suffix: '+', label: 'مشروع أرضيات من 100 عميل', who: 'حملة إعلانات ميتا' },
    ],
    testimonials: [
      { industry: 'تصميم داخلي', quote: 'خلال 3 أسابيع وصلتنا استفسارات أكثر مما نستطيع التعامل معه. اضطررنا لتوظيف شخصين إضافيين لإدارة الطلبات.', name: 'ماريا', company: 'Zero Degree Interior LLC', metric: 'أكثر من 80 عميل مؤهَّل شهرياً' },
      { industry: 'تنسيق حدائق', quote: 'بدأ الناس يتعرّفون على علامتنا ويتصلون بنا مباشرة. لم يحدث ذلك قبل RizcoReach.', name: 'رحات', company: 'Zaitona Landscaping LLC', metric: 'أصبحت العلامة الرائدة في تنسيق الحدائق بدبي' },
      { industry: 'تصميم داخلي وتشطيبات', quote: 'جودة العملاء مذهلة. أصحاب منازل جاهزون للحجز، لا مجرد متصفّحين.', name: 'سماح', company: 'Interiofy Spaces LLC', metric: 'محجوزون لمدة 6 أسابيع مقدماً' },
      { industry: 'تصميم داخلي فاخر', quote: 'انتقلنا من أشهر هادئة إلى قائمة مشاريع ممتلئة. إعلانات ميتا التي تديرها RizcoReach في مستوى مختلف تماماً.', name: 'أمبريا', company: 'Luna Interiors', metric: '3 أضعاف الإيرادات الشهرية خلال أقل من 90 يوماً' },
      { industry: 'تقنية المعلومات والبرمجيات', quote: 'انتقلنا من التواصل البارد إلى تدفّق ثابت من الطلبات الواردة. جودة عملاء الشركات مختلفة تماماً عمّا كنّا نحصل عليه.', name: 'عمر', company: 'NexusTech Solutions LLC', metric: 'أكثر من 35 عميل شركات مؤهَّل شهرياً' },
      { industry: 'الرعاية الصحية والعيادات', quote: 'جدول مواعيدنا ممتلئ أخيراً بالمرضى المناسبين. فهمت RizcoReach طبيعة عيادتنا واستهدفت من نحتاجهم بالضبط.', name: 'د. سارة', company: 'Elite Aesthetic Clinic LLC', metric: 'أكثر من 60 حجز مريض شهرياً' },
      { industry: 'اللياقة والبيلاتس', quote: 'تضاعف تحويل التجارب إلى اشتراكات. بنت RizcoReach مساراً يجلب أشخاصاً جاهزين فعلاً للالتزام.', name: 'ليلى', company: 'CorePilates Studio LLC', metric: 'أكثر من 50 مشترك جديد خلال 90 يوماً' },
      { industry: 'خدمات الشركات', quote: 'كنا ننفق على الإعلانات دون أي عائد. أعادت RizcoReach بناء مسارنا بالكامل، وخلال 3 أشهر أصبح لدينا تدفّق ثابت من عملاء الشركات.', name: 'أحمد', company: 'Prime Advisory LLC', metric: 'أكثر من 20 استفسار من الشركات شهرياً' },
    ],
    audio: {
      label: 'شهادة عميل',
      title: 'اسمعها من عملائنا.',
      name: 'محمد البطراوي',
      company: 'بستان العز لتنسيق الحدائق · الشارقة، الإمارات',
      deliveredLabel: 'ما قدّمناه',
      delivered: ['عملاء مؤهَّلون بانتظام كل شهر', 'إعداد وإدارة كاملة لإعلانات ميتا', 'إنتاج تصاميم إعلانية تلفت الانتباه', 'نموّ حقيقي، لا مجرد نقرات'],
      quote: 'أحد العملاء الذين وصلونا عبر إعلانات إنستغرام وفيسبوك قرر العمل معنا. لنواصل الحصول على مزيد من الطلبات والعملاء.',
      listen: 'استمع إلى الشهادة',
    },
  },
  cases: {
    label: 'إعلانات ميتا · دراسات حالة',
    title: 'تحتاج عملاء الآن؟<br/><em>شاهد حملاتنا على أرض الواقع.</em>',
    sub: 'حملات إعلانات ميتا ومراكز عملاء حقيقية أدرناها لشركات تحسين منازل في الإمارات. الهيكل والتصاميم والأرقام.',
    items: [
      { tag: 'تنسيق حدائق · حملة', t: 'كيف حققنا أكثر من 100 استفسار لشركة تنسيق حدائق في دبي', d: 'هيكل حملة ميتا والتصاميم والاستهداف الذي حوّل الإنفاق الإعلاني إلى سيل من العملاء المؤهَّلين.', stats: [{ v: '+100', l: 'إجمالي الاستفسارات' }, { v: '+50', l: 'عميل مؤهَّل' }, { v: '+75 ألف', l: 'درهم في قائمة الإيرادات' }] },
      { tag: 'تنسيق حدائق · مركز العملاء', t: 'داخل مركز العملاء على ميتا الذي أبقى هذه الشركة محجوزة بالكامل', d: 'كيف نلتقط طلبات أصحاب المنازل ونؤهّلها ونسلّمها لحظياً، فلا يطارد عميلنا جهة اتصال باردة مجدداً.', stats: [{ v: '+100', l: 'إجمالي الاستفسارات' }, { v: '+50', l: 'عميل مؤهَّل' }] },
      { tag: 'أرضيات · حملة', t: '100 عميل لشركة أرضيات إماراتية: الحملة بالتفصيل', d: 'نظام جلب 100 عميل مؤهَّل، تحوّل أكثر من 60 منهم إلى مشاريع أرضيات ناجحة.', stats: [{ v: '100', l: 'عميل' }, { v: '+60', l: 'مشروع ناجح' }] },
      { tag: 'أرضيات · مركز العملاء', t: 'داخل مركز العملاء وراء أكثر من 60 مشروع أرضيات ناجح', d: 'الهيكل الذي يلتقط طلبات أصحاب المنازل ويؤهّلها ويسلّمها مباشرة للفريق. بلا تواصل بارد ولا متابعات مهدرة.', stats: [{ v: '100', l: 'عميل' }, { v: '+60', l: 'مشروع ناجح' }] },
    ],
    play: 'تشغيل دراسة الحالة',
    cta: 'احصل على عملاء أكثر',
  },
  tools: {
    label: 'أدوات نموّ مجانية',
    title: 'مفيدة حتى<br/><em>قبل أن تتصل بنا.</em>',
    sub: 'ابدأ بحاسبة إعلانات ميتا: اعرف كم عميلاً يمكن أن تجلبه ميزانيتك. وبقية الأدوات هنا إن احتجتها.',
    items: [
      { key: 'ads', t: 'حاسبة إعلانات ميتا', d: 'توقّع العملاء وتكلفة العميل والعائد من ميزانيتك.', href: '/tools/meta-ads-calculator', icon: 'target', cta: 'توقّع' },
      { key: 'audit', t: 'فحص الموقع الإلكتروني', d: 'فحص فوري للسيو والسرعة والتحويل لأي رابط.', href: '/tools/website-audit', icon: 'gauge', cta: 'ابدأ الفحص' },
      { key: 'seo', t: 'حاسبة عائد السيو', d: 'اعرف قيمة تصدّر الصفحة الأولى لعملك.', href: '/tools/seo-calculator', icon: 'trending', cta: 'احسب' },
      { key: 'est', t: 'مُخطِّط مشروع الموقع', d: 'حدّد الصفحات والميزات والجدول الزمني لموقعك الجديد.', href: '/tools/website-estimator', icon: 'sliders', cta: 'خطّط موقعي' },
    ],
  },
  industries: {
    label: 'القطاعات التي نخدمها',
    title: 'حيث حقّقت<br/><em>استراتيجيتنا النتائج.</em>',
    sub: 'نتعمّق في قطاعات محددة، وهذا بالضبط سبب نتائجنا.',
    view: 'عرض',
  },
  about: {
    label: 'عن RizcoReach',
    title: 'صُنعت في دبي.<br/><em>صُنعت للعملاء.</em>',
    paras: [
      'RizcoReach وكالة إعلانات ميتا مقرّها دبي. ندير حملات فيسبوك وإنستغرام للشركات الصغيرة والمتوسطة الطموحة في الإمارات، من العرض والتصاميم إلى مركز العملاء الذي يؤهّل كل طلب. استثمرنا أكثر من 5 ملايين درهم في الإعلانات المدفوعة في دبي والخليج، ولذلك نعرف ما الذي يحقق التحويل في هذا السوق.',
      'عملنا مع شركات مقاولات ومصمّمي ديكور وشركات تقنية وعيادات واستوديوهات لياقة ومزوّدي خدمات شركات وغيرهم الكثير. والنمط دائماً واحد: شركة ممتازة بلا تدفّق ثابت من العملاء الجدد. وعندما يساعد ذلك الإعلانات على التحويل، نبني أيضاً الموقع والسيو خلفها.',
    ],
    tags: ['مقرّنا دبي', 'متخصّصو إعلانات ميتا', 'فيسبوك وإنستغرام', 'استقطاب العملاء', 'نموّ الشركات', 'المواقع والسيو', 'الإمارات والخليج', '+5 سنوات خبرة'],
    officeLabel: 'الاستوديو',
    office: 'دبي، الإمارات العربية المتحدة',
  },
  process: {
    label: 'كيف نعمل',
    title: 'بداية بسيطة.<br/><em>نتائج جادّة.</em>',
    sub: 'البدء يستغرق 15 دقيقة. بعدها نتولّى العرض والتصاميم والإطلاق والتحسين.',
    steps: [
      { t: 'حدّثنا عن عملك', d: 'نموذج قصير يستغرق نحو دقيقة.' },
      { t: 'اختر موعد مكالمتك', d: 'اختر موعداً لمدة 30 دقيقة يناسبك بعد النموذج مباشرة. بلا عروض بيع ولا ضغط، فقط لنعرف إن كنا الخيار المناسب.' },
      { t: 'خطة الحملة', d: 'ندرس سوقك وعرضك وما يعلنه منافسوك، ثم نرسم الزاوية والتصاميم ونموذج الطلب، بسعر شهري ثابت.' },
      { t: 'الإطلاق والتوسّع', d: 'تنطلق الحملات مع التتبّع، وتصل الطلبات مباشرة إلى فريقك. نجدّد التصاميم أسبوعياً ونوسّع ما ينجح.' },
    ],
  },
  notfit: {
    label: 'الصراحة أولاً',
    title: 'متى <em>لا</em> نكون<br/>الخيار المناسب.',
    sub: 'نفضّل أن نقول هذا من البداية بدلاً من إضاعة وقتك أو وقتنا.',
    items: [
      { t: 'الشركات الكبرى', d: 'نعمل مع الشركات الصغيرة والمتوسطة والشركات التي يقودها مؤسسوها، لا مع الشركات الكبرى ذات القرارات عبر اللجان.' },
      { t: 'ميزانيات زرّ الترويج', d: 'إن كنت تريد من يضغط "ترويج المنشور" بأقل رسوم ممكنة، فلسنا الخيار المناسب. نحن ندير الإعلانات كنظام مبيعات.' },
      { t: 'المعجزات بين ليلة وضحاها', d: 'الأسابيع الأولى من أي حملة لتعلّم ما يحقق التحويل. من يعدك بسيل من المبيعات من اليوم الأول يبيعك شيئاً محفوفاً بالمخاطر.' },
      { t: 'خدمة أساسية ضعيفة', d: 'المزيد من العملاء لن يُصلح خدمة ضعيفة، بل سيكشفها أسرع.' },
      { t: 'لا أحد للمتابعة', d: 'إن لم يكن في فريقك من يردّ على العملاء بسرعة ويُغلق الصفقات، فالمزيد من الإعلانات سيخلق الإحباط فقط.' },
      { t: 'لا قدرة على التنفيذ', d: 'إن لم تكن قادراً على استيعاب مزيد من العمل الآن، فانتظر حتى تستطيع. نحن نوسّع ما ينجح بالفعل.' },
    ],
  },
  faq: {
    label: 'الأسئلة الشائعة',
    title: 'أسئلة تصلنا<br/><em>باستمرار.</em>',
    more: 'لديك سؤال آخر؟',
    moreCta: 'اسألنا مباشرة',
    items: [
      { q: 'مع أي القطاعات تعملون؟', a: 'نعمل مع الشركات الصغيرة والمتوسطة الطموحة في المقاولات وتحسين المنازل، وتقنية المعلومات والبرمجيات، والرعاية الصحية والعيادات، واللياقة والبيلاتس، وخدمات الشركات والمحاسبة، وتنسيق الحدائق، والمكياج الدائم والتجميل، والخدمات المهنية. إن كنت شركة نامية في الإمارات تحتاج عملاء مؤهَّلين أكثر، فغالباً نستطيع مساعدتك.' },
      { q: 'لماذا إعلانات ميتا؟', a: 'عملاؤك يقضون ساعات يومياً على فيسبوك وإنستغرام. استهداف ميتا يضع عرضك أمام الأشخاص والمناطق التي تشتري منك بالضبط، ونماذج الطلب تتيح لهم التواصل بلمستين. وللخدمات المحلية والمرئية وعالية القيمة في الإمارات، هي أسرع طريق إلى تدفّق ثابت من العملاء.' },
      { q: 'من هو العميل المؤهَّل؟', a: 'شخص لديه نيّة حقيقية للمضي قدماً، وميزانية تناسب ما يطلبه، ووافق على زيارة موقع أو موعد غداً أو بعد غد. لشركة التشطيبات يعني ذلك زيارة موقع، وللصالون أو العيادة موعداً محجوزاً.' },
      { q: 'متى تتصلون بعملائي؟', a: 'خلال دقائق، غالباً خلال 5 إلى 6 دقائق. نجري أولاً فحصاً سريعاً لخلفية العميل بأدوات الذكاء الاصطناعي ومنصات مثل لينكدإن، ثم يتصل به منسّقو المواعيد أو يراسلونه عبر واتساب للتأكد من مشروعه وميزانيته وتوقيته.' },
      { q: 'كيف أستلم العملاء؟', a: 'عبر واتساب أو البريد الإلكتروني، كما تفضّل. لا يصلك إلا من اجتاز الفحص والمكالمة.' },
      { q: 'متى سأرى العملاء؟', a: 'يمكن أن تبدأ الحملات بجلب الطلبات بعد الإطلاق بوقت قصير. الأسابيع الأولى لتعلّم ما يحقق التحويل، ثم نحسّن أسبوعياً نحو العملاء المؤهَّلين. وإن لم تحصل على عميل مؤهَّل خلال أول 14 يوماً، نردّ رسومنا كاملة.' },
      { q: 'كم التكلفة؟', a: 'سعر شهري ثابت، بدون رسوم إعداد وبلا عقود ملزمة. ميزانيتك الإعلانية منفصلة عن رسومنا. يعتمد السعر على سوقك وأهدافك، ونؤكّده في مكالمتنا الأولى قبل بدء أي عمل.' },
      { q: 'هل أحتاج إلى موقع إلكتروني؟', a: 'لا. نماذج الطلب في ميتا تتيح للناس التواصل دون مغادرة فيسبوك أو إنستغرام. وإن كان الموقع سيساعد إعلاناتك على التحويل، يمكننا بناؤه أيضاً.' },
      { q: 'هل تصمّمون الإعلانات؟', a: 'نعم. الاستراتيجية وكتابة الإعلانات وإنتاج التصاميم كلها جزء من الخدمة، مع تصاميم جديدة كل أسبوع للحفاظ على قوة الأداء.' },
      { q: 'كيف تبدو مرحلة البدء؟', a: 'بعد مكالمة الاستراتيجية نتفق على عرضك، ونجمع أصول علامتك، ونُعدّ حسابك الإعلاني والتتبّع ونماذج الطلب. توافق على الإعلانات قبل أن يُنشر أي شيء، ثم نطلق الحملات ونقدّم تقارير عن العملاء وتكلفة العميل وما تحوّل إلى إيرادات.' },
      { q: 'هل ما زلتم تبنون المواقع وتقدّمون السيو؟', a: 'نعم. كثير من العملاء يجمعون بين الإعلانات وموقع مبني للتحويل، وسيو يواصل جلب الطلبات مع الوقت. نبني مواقع سريعة ومخصّصة للجوال أولاً بالعربية والإنجليزية.' },
    ],
  },
};

export const home = { en, ar };
