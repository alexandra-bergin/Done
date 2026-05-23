export type FamilyMemberRole = 'parent' | 'kid';

export interface FamilyMember {
  id: string;
  name: string;
  role: FamilyMemberRole;
  color: string;
  dob: string | null;
  createdAt: Date;
}

export interface Household {
  id: string;
  name: string;
  timezone: string;
  zip: string | null;
  members: FamilyMember[];
}
