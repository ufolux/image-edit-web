/**
 * 各国证件照规格。
 *
 * 只写在签发机构自己的网页上读到的数字，每一条都附原页面。没读到的就不写，界面会说明“官方没写”。
 * 改数字之前请重新打开 src 里的页面核对，并更新 READ。
 */
import type { Key } from '../i18n';

/** 最近一次逐条核对官方页面的日期 */
export const READ = '2027-01-01';

export type Doc = 'passport' | 'abroad' | 'visa' | 'evisa' | 'dv' | 'id' | 'mynumber' | 'pr' | 'ica';
/** online 是上传的电子照，paper 是印出来的 */
export type Way = 'online' | 'paper' | 'both';
type Range = readonly [number, number];

export interface Spec {
  id: string;
  /** 两位地区代码。EU 在这里指申根签证 */
  region: string;
  doc: Doc;
  way: Way;
  /**
   * make：按规格裁好；upload：官方要原图，由官方系统裁，这里只检查；
   * pro：只收照相馆或现场拍的，做了也用不上
   */
  mode: 'make' | 'upload' | 'pro';
  /** 印出来的宽高，毫米 */
  mm?: Range;
  /** 电子照的像素：宽高。给了 pxMax 就是一个范围 */
  px?: Range;
  pxMax?: Range;
  dpi?: number;
  /** 下巴到头顶占照片高度的多少 */
  head?: Range;
  /** 官方没写头部大小时，先按这个比例放 */
  aim?: number;
  /** 头顶到上边、下巴到下边、两眼到下边，占高度的多少 */
  top?: Range;
  bottom?: Range;
  eyes?: Range;
  /** 眼睛高度官方写的是“应当”，不是“必须” */
  eyesSoft?: boolean;
  /** 脸的中线可以偏离正中多少，占宽度 */
  center?: number;
  /** white 只收白色，offwhite 白或米白，light 浅色，grey 浅灰或奶油色，tint 浅色但不要白色，undefined 官方没写 */
  bg?: 'white' | 'offwhite' | 'whitegrey' | 'light' | 'grey' | 'tint';
  /** 文件大小，KB */
  kb?: readonly [number | null, number | null];
  /** 官方明确不收修改过的照片 */
  noEdit?: boolean;
  glasses?: 'no' | 'avoid';
  /** 头顶按头发最高处算 */
  hair?: boolean;
  months?: number;
  notes?: Key[];
  src: readonly string[];
}

const mmRange = (lo: number, hi: number, of: number): Range => [lo / of, hi / of];
const IRCC = 'https://www.canada.ca/en/immigration-refugees-citizenship/services';
const STATE = 'https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos';

export const SPECS: readonly Spec[] = [
  // ---------- 中国大陆 ----------
  {
    id: 'cn-passport', region: 'CN', doc: 'passport', way: 'both', mode: 'make', mm: [33, 48], head: mmRange(28, 33, 48), top: mmRange(3, 5, 48), bottom: [7 / 48, 1],
    bg: 'white', kb: [30, 80], noEdit: true,
    src: ['https://rs.china-embassy.gov.cn/lsyw/tongzhi/202108/P020220801794865077673.pdf', 'https://losangeles.china-consulate.gov.cn/lbqw/lszj/hzlxz/202401/t20240103_11216138.htm'],
  },
  {
    // 脸宽要求 205±14 像素，界面不量脸宽，用头高近似摆放
    id: 'cn-visa-online', region: 'CN', doc: 'visa', way: 'online', mode: 'make', px: [354, 472], aim: 0.66, top: [10 / 472, 70 / 472], eyes: [256 / 472, 1],
    bg: 'white', kb: [40, 120], notes: ['idn.cnface'],
    src: ['https://ma.china-embassy.gov.cn/lsfw/zytz/202504/t20250427_11605604.htm'],
  },
  {
    id: 'cn-visa-paper', region: 'CN', doc: 'visa', way: 'paper', mode: 'make', mm: [33, 48], head: mmRange(28, 33, 48), top: mmRange(3, 5, 48),
    bg: 'white', notes: ['idn.cnvisa'],
    src: ['https://ma.china-embassy.gov.cn/lsfw/zytz/202504/t20250427_11605604.htm', 'https://ch.china-embassy.gov.cn/ls_fw_s/sbqz/201612/t20161207_3389869.htm', 'https://losangeles.china-consulate.gov.cn/chn/lbqw/lszj/fhqz/202401/t20240103_11216139.htm'],
  },
  {
    id: 'cn-id', region: 'CN', doc: 'id', way: 'online', mode: 'make', px: [358, 441], dpi: 350, aim: 0.72, bg: 'white', notes: ['idn.cnid'],
    src: ['http://zwfw-new.hunan.gov.cn/hnzwfw/1/186/196/277/43191/43192/content_102671.html', 'https://www.bjhd.gov.cn/ztzx/2025/webIdCard/cjwt/202508/t20250826_4784248.shtml'],
  },
  // ---------- 香港、台湾 ----------
  {
    id: 'hk-passport', region: 'HK', doc: 'passport', way: 'both', mode: 'make', mm: [40, 50], px: [1280, 1600], head: mmRange(32, 36, 50), bg: 'white', kb: [null, 5120],
    src: ['https://www.immd.gov.hk/eng/residents/immigration/traveldoc/photorequirements.html'],
  },
  {
    id: 'tw-passport', region: 'TW', doc: 'passport', way: 'both', mode: 'make', mm: [35, 45], px: [413, 531], head: mmRange(32, 36, 45), bg: 'white', noEdit: true,
    src: ['https://www.boca.gov.tw/cp-16-4123-c2932-1.html', 'https://ppass.boca.gov.tw/cp-48-241-4cce6-2.html'],
  },
  {
    id: 'tw-id', region: 'TW', doc: 'id', way: 'both', mode: 'make', mm: [35, 45], px: [413, 531], pxMax: [1654, 2126], head: mmRange(32, 36, 45), bg: 'white', kb: [null, 5120], noEdit: true,
    src: ['https://www.ris.gov.tw/documents/html/5/3/187.html'],
  },
  // ---------- 美国 ----------
  {
    id: 'us-visa-online', region: 'US', doc: 'visa', way: 'online', mode: 'make', px: [600, 600], pxMax: [1200, 1200], head: [0.5, 0.69], eyes: [0.56, 0.69], eyesSoft: true, hair: true, bg: 'offwhite', kb: [null, 240], noEdit: true, glasses: 'no',
    src: [`${STATE}/digital-image-requirements.html`, `${STATE}/photo-composition-template.html`],
  },
  {
    id: 'us-visa-paper', region: 'US', doc: 'visa', way: 'paper', mode: 'make', mm: [50.8, 50.8], head: [0.5, 0.69], eyes: [0.56, 0.69], eyesSoft: true, hair: true, bg: 'offwhite', noEdit: true, glasses: 'no',
    src: [`${STATE}.html`, `${STATE}/photo-composition-template.html`],
  },
  {
    id: 'us-dv', region: 'US', doc: 'dv', way: 'online', mode: 'make', px: [600, 600], head: [0.5, 0.69], eyes: [0.56, 0.69], eyesSoft: true, hair: true, bg: 'offwhite', kb: [null, 240], noEdit: true, glasses: 'no', notes: ['idn.dv'],
    src: [`${STATE}/photo-composition-template.html`, 'https://travel.state.gov/content/dam/visas/Diversity-Visa/DV-Instructions-Translations/DV-2026-Instructions-Translations/DV%202026%20Plain%20Language%20Instructions%20and%20FAQs.pdf'],
  },
  {
    id: 'us-passport-paper', region: 'US', doc: 'passport', way: 'paper', mode: 'make', mm: [50.8, 50.8], head: mmRange(25.4, 35, 50.8), bg: 'offwhite', noEdit: true, glasses: 'no',
    src: ['https://travel.state.gov/en/passports/apply/help/photos.html'],
  },
  {
    id: 'us-passport-online', region: 'US', doc: 'passport', way: 'online', mode: 'upload', bg: 'offwhite', kb: [54, 10240], noEdit: true, glasses: 'no', notes: ['idn.usupload'],
    src: ['https://travel.state.gov/en/passports/renew-replace/online/upload-digital-photo.html'],
  },
  // ---------- 加拿大 ----------
  { id: 'ca-passport', region: 'CA', doc: 'passport', way: 'both', mode: 'pro', noEdit: true, notes: ['idn.castudio'], src: [`${IRCC}/canadian-passports/photos.html`] },
  { id: 'ca-pr', region: 'CA', doc: 'pr', way: 'both', mode: 'pro', noEdit: true, notes: ['idn.castudio'], src: [`${IRCC}/permanent-residents/card/photos.html`] },
  {
    id: 'ca-visa', region: 'CA', doc: 'visa', way: 'paper', mode: 'make', mm: [35, 45], head: mmRange(31, 36, 45), bg: 'light', noEdit: true, notes: ['idn.strict'],
    src: [`${IRCC}/application/application-forms-guides/temporary-resident-visa-application-photograph-specifications.html`, 'https://www.canada.ca/content/dam/ircc/migration/ircc/english/pdf/photospecs-e.pdf'],
  },
  // ---------- 英国、爱尔兰 ----------
  {
    id: 'gb-passport-online', region: 'GB', doc: 'passport', way: 'online', mode: 'upload', px: [600, 750], bg: 'light', kb: [50, 10240], noEdit: true, glasses: 'avoid', notes: ['idn.gbupload'],
    src: ['https://www.gov.uk/photos-for-passports', 'https://www.passport.service.gov.uk/help/photo-rules'],
  },
  {
    id: 'gb-passport-paper', region: 'GB', doc: 'passport', way: 'paper', mode: 'make', mm: [35, 45], head: mmRange(29, 34, 45), bg: 'grey', noEdit: true, glasses: 'avoid',
    src: ['https://www.gov.uk/photos-for-passports/photo-requirements', 'https://www.gov.uk/government/publications/passport-photos-guide-for-photographers/guidance-for-photographers'],
  },
  {
    id: 'gb-visa', region: 'GB', doc: 'visa', way: 'online', mode: 'make', px: [600, 750], pxMax: [2400, 3000], aim: 0.6, bg: 'light', kb: [50, 6144], noEdit: true, notes: ['idn.shoulders'],
    src: ['https://www.gov.uk/guidance/how-to-take-a-photo-for-a-visa-application-or-permission'],
  },
  {
    id: 'ie-passport', region: 'IE', doc: 'passport', way: 'paper', mode: 'make', mm: [35, 45], head: [0.7, 0.8], noEdit: true,
    src: ['https://www.ireland.ie/en/dfa/passports/photo-guidelines/'],
  },
  // ---------- 申根和欧洲 ----------
  {
    id: 'eu-visa', region: 'EU', doc: 'visa', way: 'paper', mode: 'make', mm: [35, 45], head: mmRange(32, 36, 45), bg: 'light', notes: ['idn.schengen'],
    src: ['https://home-affairs.ec.europa.eu/document/download/5bb16566-c8c2-4afb-b038-530f488cb72a_en?filename=icao_photograph_guidelines_en.pdf', 'https://kuwait.diplo.de/resource/blob/2079290/153d98a9ab09f4702a0d796b5000a6f6/pdf-bio-photo-data.pdf'],
  },
  { id: 'de-passport', region: 'DE', doc: 'passport', way: 'online', mode: 'pro', notes: ['idn.destudio'], src: ['https://stadt.muenchen.de/news/digitale-passbilder.html'] },
  { id: 'de-id', region: 'DE', doc: 'id', way: 'online', mode: 'pro', notes: ['idn.destudio'], src: ['https://stadt.muenchen.de/news/digitale-passbilder.html'] },
  {
    id: 'de-passport-abroad', region: 'DE', doc: 'abroad', way: 'paper', mode: 'make', mm: [35, 45], head: mmRange(32, 36, 45), bg: 'light', notes: ['idn.deabroad'],
    src: ['https://spanien.diplo.de/es-de/service/2591930-2591930', 'https://ramallah.diplo.de/resource/blob/1605176/2d5c72d618dbe6a2d8f787adede0a274/faq-passbildanforderungen-data.pdf'],
  },
  { id: 'fr-passport', region: 'FR', doc: 'passport', way: 'paper', mode: 'pro', notes: ['idn.frstudio'], src: ['https://www.service-public.gouv.fr/particuliers/vosdroits/F10619?lang=en'] },
  { id: 'fr-id', region: 'FR', doc: 'id', way: 'paper', mode: 'pro', notes: ['idn.frstudio'], src: ['https://www.service-public.gouv.fr/particuliers/vosdroits/F10619?lang=en'] },
  {
    id: 'it-id', region: 'IT', doc: 'id', way: 'both', mode: 'make', mm: [35, 45], dpi: 400, head: [0.7, 0.8], eyes: mmRange(23, 31, 45), bg: 'light', kb: [null, 500], noEdit: true,
    src: ['https://www.cartaidentita.interno.gov.it/en/request-cie/photo-acquisition-process/', 'https://conshouston.esteri.it/en/servizi-consolari-e-visti/servizi-per-il-cittadino-italiano/electronic-identity-card-cie/linee-guida-foto-icao/'],
  },
  {
    id: 'es-id', region: 'ES', doc: 'id', way: 'paper', mode: 'make', mm: [26, 32], aim: 0.72, bg: 'white',
    src: ['https://www.dnielectronico.es/PortalDNIe/PRF1_Cons02.action?pag=REF_1084'],
  },
  {
    id: 'es-passport', region: 'ES', doc: 'passport', way: 'paper', mode: 'make', mm: [26, 32], aim: 0.72, bg: 'white',
    src: ['https://www.interior.gob.es/opencms/es/servicios-al-ciudadano/tramites-y-gestiones/pasaporte/procedimiento-de-expedicion/'],
  },
  {
    id: 'nl-passport', region: 'NL', doc: 'passport', way: 'paper', mode: 'make', mm: [35, 45], head: mmRange(26, 30, 45), bg: 'light', noEdit: true,
    src: ['https://www.government.nl/themes/justice-security-and-defence/identification-documents/requirements-for-photos', 'https://www.netherlandsworldwide.nl/passport-id-card/photo-requirements'],
  },
  {
    id: 'nl-id', region: 'NL', doc: 'id', way: 'paper', mode: 'make', mm: [35, 45], head: mmRange(26, 30, 45), bg: 'light', noEdit: true,
    src: ['https://www.government.nl/themes/justice-security-and-defence/identification-documents/requirements-for-photos', 'https://www.netherlandsworldwide.nl/passport-id-card/photo-requirements'],
  },
  {
    id: 'ch-id', region: 'CH', doc: 'id', way: 'paper', mode: 'make', mm: [35, 45], head: mmRange(29, 34, 45), bg: 'light', months: 12, notes: ['idn.ch'],
    src: ['https://www.fedpol.admin.ch/dam/de/sd-web/ZA--3ny9zRWt/fotomustertafel.pdf', 'https://www.ch.ch/en/applying-passport-identity-card/'],
  },
  // ---------- 澳大利亚、新西兰 ----------
  {
    id: 'au-passport', region: 'AU', doc: 'passport', way: 'paper', mode: 'make', mm: [35, 45], head: mmRange(32, 36, 45), bg: 'whitegrey', noEdit: true, glasses: 'no', notes: ['idn.au'],
    src: ['https://www.passports.gov.au/PhotoGuidelines'],
  },
  {
    id: 'nz-passport', region: 'NZ', doc: 'passport', way: 'online', mode: 'make', px: [900, 1200], pxMax: [4500, 6000], aim: 0.7, bg: 'light', kb: [250, 5120], noEdit: true,
    src: ['https://www.passports.govt.nz/passport-photos'],
  },
  {
    id: 'nz-visa', region: 'NZ', doc: 'visa', way: 'online', mode: 'make', px: [900, 1200], pxMax: [2250, 3000], head: [0.7, 0.8], bg: 'tint', kb: [500, 3072],
    src: ['https://www.immigration.govt.nz/new-zealand-visas/apply-for-a-visa/tools-and-information/acceptable-photos/uploading-visa-photo-error-messages', 'https://www.immigration.govt.nz/assets/inz/documents/apply-for-a-visa/Taking-acceptable-visa-photos.pdf'],
  },
  // ---------- 日本、韩国 ----------
  {
    id: 'jp-passport', region: 'JP', doc: 'passport', way: 'both', mode: 'make', mm: [35, 45], head: mmRange(32, 36, 45), center: 2 / 35, bg: 'light', kb: [null, 600], noEdit: true,
    src: ['https://www.mofa.go.jp/mofaj/files/100171389.pdf', 'https://www.mofa.go.jp/mofaj/toko/passport/page24_002222.html'],
  },
  {
    id: 'jp-mynumber', region: 'JP', doc: 'mynumber', way: 'paper', mode: 'make', mm: [35, 45], head: mmRange(32, 36, 45), top: mmRange(2, 6, 45), center: 2 / 35, bg: 'light', noEdit: true,
    src: ['https://www.kojinbango-card.go.jp/apprec/apply/facephoto/'],
  },
  {
    id: 'kr-passport', region: 'KR', doc: 'passport', way: 'both', mode: 'make', mm: [35, 45], px: [413, 531], head: mmRange(32, 36, 45), bg: 'white', kb: [null, 500], noEdit: true,
    src: ['https://www.passport.go.kr/home/kor/onlinePhotoVerify/index.do?menuPos=33'],
  },
  {
    id: 'kr-visa', region: 'KR', doc: 'visa', way: 'paper', mode: 'make', mm: [35, 45], head: mmRange(25, 35, 45), bg: 'light',
    src: ['https://overseas.mofa.go.kr/us-losangeles-en/brd/m_4394/view.do?seq=725383'],
  },
  // ---------- 新加坡、马来西亚、印度 ----------
  {
    id: 'sg-ica', region: 'SG', doc: 'ica', way: 'online', mode: 'make', px: [400, 514], aim: 0.7, bg: 'white', kb: [null, 8192],
    src: ['https://www.ica.gov.sg/photo-guidelines', 'https://www.ica.gov.sg/docs/default-source/ica/ipses/pr-document-checklist.pdf?sfvrsn=ffa4df1c_91'],
  },
  { id: 'my-passport', region: 'MY', doc: 'passport', way: 'both', mode: 'pro', notes: ['idn.mylive'], src: ['https://www.imi.gov.my/index.php/en/main-services/passport/malaysian-international-passport/'] },
  {
    id: 'my-esd', region: 'MY', doc: 'visa', way: 'online', mode: 'make', mm: [35, 50], head: mmRange(30, 35, 50), top: mmRange(4, 6, 50), bottom: mmRange(5, 10, 50), bg: 'white', kb: [null, 25], notes: ['idn.myesd'],
    src: ['https://esd.imi.gov.my/portal/photo-requirements/'],
  },
  {
    id: 'in-passport', region: 'IN', doc: 'passport', way: 'online', mode: 'make', px: [630, 810], head: [0.8, 0.85], hair: true, bg: 'white', noEdit: true,
    src: ['https://mportal.passportindia.gov.in/pdf/Guidelines_for_ICAO_Compliant_Photographs_for_Passport_Applications.pdf'],
  },
  {
    id: 'in-evisa', region: 'IN', doc: 'evisa', way: 'online', mode: 'make', px: [600, 600], pxMax: [1000, 1000], aim: 0.65, hair: true, bg: 'light', kb: [10, 1024], glasses: 'no',
    src: ['https://indianvisaonline.gov.in/evisa/'],
  },
  {
    id: 'in-visa', region: 'IN', doc: 'visa', way: 'online', mode: 'make', px: [350, 350], pxMax: [1000, 1000], head: [0.5, 0.7], eyes: [0.6, 0.7], hair: true, bg: 'light', kb: [10, 300],
    src: ['https://indianvisaonline.gov.in/visa/VSS_IMAGE.pdf', 'https://www.eoibucharest.gov.in/docs/Photo%20Requirements%20for%20Visa.pdf'],
  },
];

/** 选单里的地区顺序 */
export const REGIONS: readonly string[] = ['CN', 'HK', 'TW', 'US', 'CA', 'GB', 'EU', 'AU', 'NZ', 'JP', 'KR', 'SG', 'MY', 'IN', 'DE', 'FR', 'IT', 'ES', 'NL', 'CH', 'IE'];

/** 成品的宽高比 */
export function ratioOf(s: Spec): number {
  const [w, h] = s.px ?? s.mm ?? [4, 5];
  return w / h;
}

/** 成品像素。有范围时尽量留住原图的清晰度，但不放大到超过官方下限。 */
export function outputSize(s: Spec, cropW: number): { w: number; h: number } {
  const ratio = ratioOf(s);
  const dpi = s.dpi ?? 300;
  const min = s.px?.[0] ?? Math.round((s.mm![0] / 25.4) * dpi);
  const max = s.pxMax?.[0] ?? min;
  const w = Math.round(Math.min(max, Math.max(min, cropW)));
  const h = w === min && s.px ? s.px[1] : Math.round(w / ratio);
  return { w, h: s.pxMax ? Math.min(h, s.pxMax[1]) : h };
}

/** 印刷时每英寸多少像素 */
export const dpiOf = (s: Spec, w: number): number => (s.mm ? Math.round((w / s.mm[0]) * 25.4) : s.dpi ?? 300);
