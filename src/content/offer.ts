/**
 * The Meta Ads offer, shared by the homepage, the industry pages and the Meta Ads service page.
 * Every claim here comes from how RizcoReach actually works (see CLAUDE.md): don't add numbers or
 * promises that aren't real.
 */

/** What a qualified lead agrees to, per industry (the guarantee definition adapts to each niche). */
const actions: Record<string, { en: string; ar: string }> = {
  'interior-design': { en: 'a site visit', ar: 'زيارة موقع' },
  'construction-home-improvement': { en: 'a site visit', ar: 'زيارة موقع' },
  'landscaping-agriculture': { en: 'a site visit', ar: 'زيارة موقع' },
  'permanent-makeup-aesthetics': { en: 'an appointment', ar: 'موعد' },
  'healthcare-clinics': { en: 'an appointment', ar: 'موعد' },
  'fitness-sports-pilates': { en: 'a trial session', ar: 'جلسة تجريبية' },
  'corporate-services-accounting': { en: 'a meeting', ar: 'اجتماع' },
  'it-software': { en: 'a meeting', ar: 'اجتماع' },
  'professional-b2b-services': { en: 'a meeting', ar: 'اجتماع' },
};
const fallback = { en: 'a site visit or an appointment', ar: 'زيارة موقع أو موعد' };

export const qualifiedAction = (lang: 'en' | 'ar', slug?: string) => (slug && actions[slug] ? actions[slug] : fallback)[lang];

const en = {
  system: {
    label: 'The Verified Lead System',
    title: 'Every lead checked and called<br/><em>before it reaches you.</em>',
    sub: 'Most agencies hand you a spreadsheet of names. We hand you people who are ready to talk.',
    steps: [
      {
        icon: 'shield',
        t: 'We check every lead',
        d: 'The moment a lead comes in, we run a quick background check with AI tools and platforms like LinkedIn, so contractors, suppliers, job seekers and competitors never reach you.',
      },
      {
        icon: 'phone',
        t: 'Our setters call within minutes',
        d: 'Our appointment setters call or WhatsApp every genuine lead within minutes, usually in 5 to 6, to confirm their project, their budget and their timing while they are still keen.',
      },
      {
        icon: 'check',
        t: 'You get the qualified ones',
        d: (action: string) => `Only leads with real intent, a budget that fits and ${action} agreed for tomorrow or the day after are sent to you, on WhatsApp or email.`,
      },
    ],
  },
  guarantee: {
    badge: 'Our guarantee',
    name: 'The 14-Day Qualified Lead Guarantee',
    promise: 'If you don’t get a qualified lead in your first 14 days, we refund our fee in full.',
    defLabel: 'What counts as a qualified lead',
    def: (action: string) =>
      `Someone with a real intent to go ahead, a budget that matches what they are asking for, and ${action} agreed for tomorrow or the day after.`,
    note: 'The guarantee covers our fee. Your ad budget is separate.',
  },
  stack: {
    label: 'What you get',
    title: 'Everything it takes<br/>to <em>fill your calendar.</em>',
    sub: 'One flat monthly rate. No setup fee. No lock-in contract.',
    items: [
      { t: 'Offer & campaign strategy', d: 'The angle and the offer your customers respond to, planned around your margins and capacity.' },
      { t: 'Ad creative & copy', d: 'Written for your niche and your area, with new creative every week.' },
      { t: 'Campaigns set up and run for you', d: 'Facebook and Instagram campaigns, lead forms and tracking, managed end to end.' },
      { t: 'Lead verification', d: 'A background check on every lead, so contractors, suppliers and job seekers are filtered out.' },
      { t: 'Appointment setters', d: 'Every genuine lead called or WhatsApped within minutes to confirm intent, budget and timing.' },
      { t: 'Qualified leads, delivered', d: 'Sent straight to your WhatsApp or email, with the site visit or appointment agreed.' },
      { t: 'Weekly reporting', d: 'Leads, cost per lead and what turned into revenue, every week.' },
      { t: 'Month-to-month', d: 'Stay because it works, not because of a contract.' },
    ],
    capacity: 'Because our setters personally call every lead within minutes, we only take on as many new clients as they can handle.',
    cta: 'Get more leads',
  },
};

const ar: typeof en = {
  system: {
    label: 'نظام العملاء المُتحقَّق منهم',
    title: 'كل عميل يُفحص ويُتّصل به<br/><em>قبل أن يصل إليك.</em>',
    sub: 'معظم الوكالات تسلّمك جدولاً بالأسماء. نحن نسلّمك أشخاصاً جاهزين للحديث.',
    steps: [
      {
        icon: 'shield',
        t: 'نفحص كل عميل',
        d: 'لحظة وصول العميل، نجري فحصاً سريعاً لخلفيته بأدوات الذكاء الاصطناعي ومنصات مثل لينكدإن، فلا يصلك المقاولون والموردون والباحثون عن عمل والمنافسون.',
      },
      {
        icon: 'phone',
        t: 'فريقنا يتصل خلال دقائق',
        d: 'يتصل منسّقو المواعيد لدينا أو يراسلون عبر واتساب كل عميل حقيقي خلال دقائق، غالباً خلال 5 إلى 6 دقائق، للتأكد من مشروعه وميزانيته وتوقيته وهو ما زال متحمّساً.',
      },
      {
        icon: 'check',
        t: 'تصلك الطلبات المؤهَّلة فقط',
        d: (action: string) => `لا يصلك إلا العملاء ذوو النيّة الحقيقية والميزانية المناسبة ممن وافقوا على ${action} غداً أو بعد غد، عبر واتساب أو البريد الإلكتروني.`,
      },
    ],
  },
  guarantee: {
    badge: 'ضماننا',
    name: 'ضمان العميل المؤهَّل خلال 14 يوماً',
    promise: 'إن لم تحصل على عميل مؤهَّل خلال أول 14 يوماً، نردّ رسومنا كاملة.',
    defLabel: 'من هو العميل المؤهَّل',
    def: (action: string) => `شخص لديه نيّة حقيقية للمضي قدماً، وميزانية تناسب ما يطلبه، ووافق على ${action} غداً أو بعد غد.`,
    note: 'يشمل الضمان رسومنا. ميزانيتك الإعلانية منفصلة.',
  },
  stack: {
    label: 'ما تحصل عليه',
    title: 'كل ما يلزم<br/><em>لملء جدولك.</em>',
    sub: 'سعر شهري ثابت. بدون رسوم إعداد. بلا عقود ملزمة.',
    items: [
      { t: 'العرض واستراتيجية الحملة', d: 'الزاوية والعرض الذي يتجاوب معه عملاؤك، مخطّطان حول هوامشك وقدرتك الاستيعابية.' },
      { t: 'التصاميم والنصوص الإعلانية', d: 'مكتوبة لتخصصك ومنطقتك، مع تصاميم جديدة كل أسبوع.' },
      { t: 'حملات نُعدّها ونديرها عنك', d: 'حملات فيسبوك وإنستغرام ونماذج الطلب والتتبّع، مُدارة بالكامل.' },
      { t: 'التحقّق من العملاء', d: 'فحص خلفية كل عميل، لاستبعاد المقاولين والموردين والباحثين عن عمل.' },
      { t: 'منسّقو المواعيد', d: 'اتصال أو رسالة واتساب لكل عميل حقيقي خلال دقائق للتأكد من النيّة والميزانية والتوقيت.' },
      { t: 'عملاء مؤهَّلون يصلون إليك', d: 'مباشرة إلى واتساب أو بريدك الإلكتروني، مع موعد الزيارة أو اللقاء متّفقاً عليه.' },
      { t: 'تقارير أسبوعية', d: 'العملاء وتكلفة العميل وما تحوّل إلى إيرادات، كل أسبوع.' },
      { t: 'شهراً بشهر', d: 'تبقى لأن النتائج تعمل، لا بسبب العقد.' },
    ],
    capacity: 'لأن فريقنا يتصل بنفسه بكل عميل خلال دقائق، لا نقبل من العملاء الجدد إلا العدد الذي يستطيع استيعابه.',
    cta: 'احصل على عملاء أكثر',
  },
};

export const offer = { en, ar };
