import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Timestamp,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import {
  DEFAULT_GST_PROFILE,
  type GstBusinessProfile,
  isValidGstin,
} from '@/lib/gstReturn';
import {
  DEFAULT_SALE_RECIPIENT_GSTIN,
  DEFAULT_SALE_RECIPIENT_NAME,
} from '@/lib/registrationSchema';

export const BUSINESS_DETAILS_COLLECTION = 'businessDetails';
export const BUSINESS_DETAILS_DOC_ID = 'primary';
export const GST_PROFILE_STORAGE_KEY = 'ses_gst_profile_v1';

export const BUSINESS_DETAILS_CONSTRAINTS = {
  legalName: { min: 1, max: 150 },
  tradeName: { max: 150 },
  gstin: { max: 15, regex: /^[a-zA-Z0-9]*$/ },
  pan: { max: 10, regex: /^[a-zA-Z0-9]*$/ },
  stateCode: { length: 2, regex: /^[0-9]{2}$/ },
  district: { max: 100, regex: /^[a-zA-Z0-9\s\-.,/&()]*$/ },
  address: { max: 300 },
  pincode: { max: 6, regex: /^[0-9]*$/ },
  phone: { max: 20, regex: /^[0-9+\-\s()]*$/ },
  email: { max: 120 },
  website: { max: 150 },
  defaultRecipientName: { max: 150 },
  defaultRecipientGstin: { max: 15, regex: /^[a-zA-Z0-9]*$/ },
  defaultHsn: { max: 8, regex: /^[0-9]*$/ },
  bankName: { max: 150 },
  accountHolder: { max: 150 },
  accountNumber: { max: 32, regex: /^[a-zA-Z0-9\s\-]*$/ },
  ifscCode: { max: 11, regex: /^[a-zA-Z0-9]*$/ },
  branchName: { max: 150 },
  updatedBy: { min: 1, max: 64, regex: /^[a-zA-Z0-9_.\-]+$/ },
} as const;

export interface BusinessDetailsFormState {
  legalName: string;
  tradeName: string;
  gstin: string;
  pan: string;
  stateCode: string;
  district: string;
  address: string;
  pincode: string;
  phone: string;
  email: string;
  website: string;
  defaultRecipientName: string;
  defaultRecipientGstin: string;
  classifySalesAs: 'b2b' | 'b2cs';
  defaultHsn: string;
  bankName: string;
  accountHolder: string;
  accountNumber: string;
  ifscCode: string;
  branchName: string;
}

export interface BusinessDetailsRecord extends BusinessDetailsFormState {
  id: string;
  updatedBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type BusinessDetailsValidationErrors = Partial<
  Record<keyof BusinessDetailsFormState, string>
>;

export function createDefaultBusinessDetails(): BusinessDetailsFormState {
  return {
    legalName: DEFAULT_GST_PROFILE.legalName,
    tradeName: '',
    gstin: DEFAULT_GST_PROFILE.gstin,
    pan: '',
    stateCode: DEFAULT_GST_PROFILE.stateCode || '08',
    district: '',
    address: '',
    pincode: '',
    phone: '',
    email: '',
    website: '',
    defaultRecipientName: DEFAULT_SALE_RECIPIENT_NAME,
    defaultRecipientGstin: DEFAULT_SALE_RECIPIENT_GSTIN,
    classifySalesAs: DEFAULT_GST_PROFILE.classifySalesAs,
    defaultHsn: DEFAULT_GST_PROFILE.defaultHsn || '9985',
    bankName: '',
    accountHolder: '',
    accountNumber: '',
    ifscCode: '',
    branchName: '',
  };
}

export function sanitizeAdminUsername(username: string | null | undefined): string {
  const cleaned = (username || 'admin').trim().replace(/[^a-zA-Z0-9_.\-]/g, '');
  if (!cleaned) return 'admin';
  return cleaned.slice(0, BUSINESS_DETAILS_CONSTRAINTS.updatedBy.max);
}

export function extractStateCodeFromGstin(gstin: string): string | null {
  const clean = gstin.trim().toUpperCase();
  if (/^\d{2}/.test(clean)) return clean.slice(0, 2);
  return null;
}

export function extractPanFromGstin(gstin: string): string | null {
  const clean = gstin.trim().toUpperCase();
  if (clean.length >= 12 && /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]/.test(clean)) {
    return clean.slice(2, 12);
  }
  return null;
}

export function toGstProfile(details: BusinessDetailsFormState): GstBusinessProfile {
  return {
    gstin: details.gstin.trim().toUpperCase(),
    legalName: details.legalName.trim() || DEFAULT_GST_PROFILE.legalName,
    stateCode:
      BUSINESS_DETAILS_CONSTRAINTS.stateCode.regex.test(details.stateCode.trim())
        ? details.stateCode.trim()
        : '08',
    defaultRecipientGstin: details.defaultRecipientGstin.trim().toUpperCase(),
    classifySalesAs: details.classifySalesAs === 'b2cs' ? 'b2cs' : 'b2b',
    defaultHsn: details.defaultHsn.replace(/\D/g, '').slice(0, 8) || '9985',
  };
}

export function parseStoredGstProfile(raw: string | null): GstBusinessProfile {
  if (!raw) return DEFAULT_GST_PROFILE;
  try {
    const parsed = JSON.parse(raw) as Partial<GstBusinessProfile>;
    const recipientGstin =
      typeof parsed.defaultRecipientGstin === 'string' &&
      parsed.defaultRecipientGstin.trim()
        ? parsed.defaultRecipientGstin.trim().toUpperCase()
        : DEFAULT_GST_PROFILE.defaultRecipientGstin;
    return {
      gstin: typeof parsed.gstin === 'string' ? parsed.gstin.trim().toUpperCase() : '',
      legalName:
        typeof parsed.legalName === 'string' && parsed.legalName.trim()
          ? parsed.legalName.trim()
          : DEFAULT_GST_PROFILE.legalName,
      stateCode:
        typeof parsed.stateCode === 'string' &&
        BUSINESS_DETAILS_CONSTRAINTS.stateCode.regex.test(parsed.stateCode.trim())
          ? parsed.stateCode.trim()
          : '08',
      defaultRecipientGstin: recipientGstin,
      classifySalesAs:
        parsed.classifySalesAs === 'b2cs' ? 'b2cs' : 'b2b',
      defaultHsn:
        typeof parsed.defaultHsn === 'string' && parsed.defaultHsn.trim()
          ? parsed.defaultHsn.replace(/\D/g, '').slice(0, 8) || '9985'
          : '9985',
    };
  } catch {
    return DEFAULT_GST_PROFILE;
  }
}

export function readCachedGstProfile(): GstBusinessProfile | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(GST_PROFILE_STORAGE_KEY);
    if (!raw) return null;
    return parseStoredGstProfile(raw);
  } catch {
    return null;
  }
}

export function writeCachedGstProfile(profile: GstBusinessProfile): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(GST_PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function mergeProfileIntoBusinessDetails(
  base: BusinessDetailsFormState,
  profile: Partial<GstBusinessProfile>
): BusinessDetailsFormState {
  return {
    ...base,
    legalName:
      profile.legalName !== undefined ? profile.legalName : base.legalName,
    gstin:
      profile.gstin !== undefined ? profile.gstin.toUpperCase() : base.gstin,
    stateCode:
      profile.stateCode !== undefined ? profile.stateCode : base.stateCode,
    defaultRecipientGstin:
      profile.defaultRecipientGstin !== undefined
        ? profile.defaultRecipientGstin.toUpperCase()
        : base.defaultRecipientGstin,
    classifySalesAs:
      profile.classifySalesAs !== undefined
        ? profile.classifySalesAs
        : base.classifySalesAs,
    defaultHsn:
      profile.defaultHsn !== undefined
        ? profile.defaultHsn.replace(/\D/g, '').slice(0, 8)
        : base.defaultHsn,
  };
}

export function normalizeBusinessDetailsPayload(
  form: BusinessDetailsFormState
): BusinessDetailsFormState {
  return {
    legalName: form.legalName.trim().slice(0, BUSINESS_DETAILS_CONSTRAINTS.legalName.max),
    tradeName: form.tradeName.trim().slice(0, BUSINESS_DETAILS_CONSTRAINTS.tradeName.max),
    gstin: form.gstin
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, BUSINESS_DETAILS_CONSTRAINTS.gstin.max),
    pan: form.pan
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, BUSINESS_DETAILS_CONSTRAINTS.pan.max),
    stateCode: BUSINESS_DETAILS_CONSTRAINTS.stateCode.regex.test(form.stateCode.trim())
      ? form.stateCode.trim()
      : '08',
    district: form.district.trim().slice(0, BUSINESS_DETAILS_CONSTRAINTS.district.max),
    address: form.address.trim().slice(0, BUSINESS_DETAILS_CONSTRAINTS.address.max),
    pincode: form.pincode.replace(/\D/g, '').slice(0, BUSINESS_DETAILS_CONSTRAINTS.pincode.max),
    phone: form.phone.trim().slice(0, BUSINESS_DETAILS_CONSTRAINTS.phone.max),
    email: form.email.trim().slice(0, BUSINESS_DETAILS_CONSTRAINTS.email.max),
    website: form.website.trim().slice(0, BUSINESS_DETAILS_CONSTRAINTS.website.max),
    defaultRecipientName: form.defaultRecipientName
      .trim()
      .slice(0, BUSINESS_DETAILS_CONSTRAINTS.defaultRecipientName.max),
    defaultRecipientGstin: form.defaultRecipientGstin
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, BUSINESS_DETAILS_CONSTRAINTS.defaultRecipientGstin.max),
    classifySalesAs: form.classifySalesAs === 'b2cs' ? 'b2cs' : 'b2b',
    defaultHsn: form.defaultHsn
      .replace(/\D/g, '')
      .slice(0, BUSINESS_DETAILS_CONSTRAINTS.defaultHsn.max),
    bankName: form.bankName.trim().slice(0, BUSINESS_DETAILS_CONSTRAINTS.bankName.max),
    accountHolder: form.accountHolder
      .trim()
      .slice(0, BUSINESS_DETAILS_CONSTRAINTS.accountHolder.max),
    accountNumber: form.accountNumber
      .trim()
      .slice(0, BUSINESS_DETAILS_CONSTRAINTS.accountNumber.max),
    ifscCode: form.ifscCode
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, BUSINESS_DETAILS_CONSTRAINTS.ifscCode.max),
    branchName: form.branchName.trim().slice(0, BUSINESS_DETAILS_CONSTRAINTS.branchName.max),
  };
}

export function validateBusinessDetailsForm(
  form: BusinessDetailsFormState
): BusinessDetailsValidationErrors {
  const errors: BusinessDetailsValidationErrors = {};
  const n = normalizeBusinessDetailsPayload(form);

  if (!n.legalName) {
    errors.legalName = 'Business legal name is required.';
  } else if (n.legalName.length > BUSINESS_DETAILS_CONSTRAINTS.legalName.max) {
    errors.legalName = `Maximum ${BUSINESS_DETAILS_CONSTRAINTS.legalName.max} characters allowed.`;
  }

  if (n.gstin && !isValidGstin(n.gstin)) {
    errors.gstin = 'Enter a valid 15-character GSTIN (e.g. 08ABCDE1234F1Z5).';
  }

  if (n.pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(n.pan)) {
    errors.pan = 'Enter a valid 10-character PAN (e.g. ABCDE1234F).';
  }

  if (!BUSINESS_DETAILS_CONSTRAINTS.stateCode.regex.test(n.stateCode)) {
    errors.stateCode = 'Select a valid 2-digit GST state code.';
  }

  if (n.district && !BUSINESS_DETAILS_CONSTRAINTS.district.regex.test(n.district)) {
    errors.district = 'District contains unsupported characters.';
  }

  if (n.pincode && n.pincode.length !== 6) {
    errors.pincode = 'PIN code must be exactly 6 digits.';
  }

  if (n.phone && !BUSINESS_DETAILS_CONSTRAINTS.phone.regex.test(n.phone)) {
    errors.phone = 'Enter a valid phone number.';
  }

  if (n.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(n.email)) {
    errors.email = 'Enter a valid email address.';
  }

  if (n.defaultRecipientGstin && !isValidGstin(n.defaultRecipientGstin)) {
    errors.defaultRecipientGstin = 'Enter a valid 15-character recipient GSTIN.';
  }

  if (n.defaultHsn && !/^\d{4,8}$/.test(n.defaultHsn)) {
    errors.defaultHsn = 'HSN/SAC code must be 4 to 8 digits.';
  }

  if (n.accountNumber && !BUSINESS_DETAILS_CONSTRAINTS.accountNumber.regex.test(n.accountNumber)) {
    errors.accountNumber = 'Account number contains unsupported characters.';
  }

  if (n.ifscCode && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(n.ifscCode)) {
    errors.ifscCode = 'Enter a valid 11-character IFSC code (e.g. SBIN0001234).';
  }

  return errors;
}

export function fromRecordData(
  id: string,
  raw: Record<string, unknown>
): BusinessDetailsRecord {
  const defaults = createDefaultBusinessDetails();
  const str = (key: keyof BusinessDetailsFormState, fallback = ''): string => {
    const val = raw[key];
    return typeof val === 'string' ? val : fallback;
  };
  return {
    id,
    legalName: str('legalName', defaults.legalName) || defaults.legalName,
    tradeName: str('tradeName', ''),
    gstin: str('gstin', '').toUpperCase(),
    pan: str('pan', '').toUpperCase(),
    stateCode: str('stateCode', defaults.stateCode) || '08',
    district: str('district', ''),
    address: str('address', ''),
    pincode: str('pincode', ''),
    phone: str('phone', ''),
    email: str('email', ''),
    website: str('website', ''),
    defaultRecipientName: str('defaultRecipientName', defaults.defaultRecipientName),
    defaultRecipientGstin: str('defaultRecipientGstin', defaults.defaultRecipientGstin).toUpperCase(),
    classifySalesAs: raw.classifySalesAs === 'b2cs' ? 'b2cs' : 'b2b',
    defaultHsn: str('defaultHsn', defaults.defaultHsn) || '9985',
    bankName: str('bankName', ''),
    accountHolder: str('accountHolder', ''),
    accountNumber: str('accountNumber', ''),
    ifscCode: str('ifscCode', '').toUpperCase(),
    branchName: str('branchName', ''),
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : 'admin',
    createdAt: (raw.createdAt as Timestamp | null | undefined) ?? null,
    updatedAt: (raw.updatedAt as Timestamp | null | undefined) ?? null,
  };
}

export async function fetchBusinessDetails(): Promise<BusinessDetailsRecord | null> {
  const docRef = doc(db, BUSINESS_DETAILS_COLLECTION, BUSINESS_DETAILS_DOC_ID);
  const snap = await getDoc(docRef);
  if (!snap.exists()) return null;
  const record = fromRecordData(snap.id, snap.data() as Record<string, unknown>);
  writeCachedGstProfile(toGstProfile(record));
  return record;
}

export async function saveBusinessDetails(
  form: BusinessDetailsFormState,
  adminUsername: string | null | undefined,
  existingRecordExists: boolean
): Promise<BusinessDetailsRecord> {
  const normalized = normalizeBusinessDetailsPayload(form);
  const updatedBy = sanitizeAdminUsername(adminUsername);
  const docRef = doc(db, BUSINESS_DETAILS_COLLECTION, BUSINESS_DETAILS_DOC_ID);

  let exists = existingRecordExists;
  if (!exists) {
    const snap = await getDoc(docRef);
    exists = snap.exists();
  }

  if (exists) {
    await updateDoc(docRef, {
      ...normalized,
      updatedBy,
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(docRef, {
      ...normalized,
      updatedBy,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  writeCachedGstProfile(toGstProfile(normalized));

  return {
    id: BUSINESS_DETAILS_DOC_ID,
    ...normalized,
    updatedBy,
  };
}
