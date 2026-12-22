import { describe, expect, it } from 'vitest';
import { createCountryQuickAddValidator, createCountryValidator, updateCountryValidator } from './country/country.validator';
import { createDestinationQuickAddValidator, createDestinationValidator, updateDestinationValidator } from './destination/destination.validator';
import { createResortQuickAddValidator, createResortValidator, updateResortValidator } from './resort/resort.validator';
import { createAccommodationQuickAddValidator, createAccommodationValidator, updateAccommodationValidator } from './accommodation/accommodation.validator';
import { createBoardBasisQuickAddValidator, createBoardBasisValidator, updateBoardBasisValidator } from './board-basis/board-basis.validator';
import { createRoomTypeQuickAddValidator, createRoomTypeValidator, updateRoomTypeValidator } from './room-type/room-type.validator';
import { createPackageTypeValidator, updatePackageTypeValidator } from './package-type/package-type.validator';

const ID = '5b0f6c1e-8f3a-4c1e-9d55-0a1f2b3c4d5e';
const OTHER = '6c1f7d2f-9a4b-4d2f-8e66-1b2a3c4d5e6f';

describe('country validators', () => {
  it('quick-add takes only the name and code; is_active and audit columns are refused', () => {
    expect(createCountryQuickAddValidator.safeParse({ body: { country_name: 'Spain', country_code: 'ES' } }).success).toBe(true);
    expect(createCountryQuickAddValidator.safeParse({ body: { country_name: 'Spain', is_active: false } }).success).toBe(false);
    expect(createCountryQuickAddValidator.safeParse({ body: { country_name: 'Spain', created_by: 'x' } }).success).toBe(false);
    expect(createCountryQuickAddValidator.safeParse({ body: { country_name: 'Spain', currency: 'EUR' } }).success).toBe(false);
  });

  it('the full form accepts currency, passport rule and the hide switch', () => {
    const r = createCountryValidator.safeParse({ body: { country_name: 'Spain', currency: 'EUR', passport_rule: 'Valid 6 months', is_active: false } });
    expect(r.success).toBe(true);
  });

  it('requires a name and refuses unknown keys on update', () => {
    expect(createCountryValidator.safeParse({ body: { country_name: '  ' } }).success).toBe(false);
    expect(updateCountryValidator.safeParse({ params: { id: ID }, body: { is_active: false } }).success).toBe(true);
    expect(updateCountryValidator.safeParse({ params: { id: ID }, body: { nonsense: 1 } }).success).toBe(false);
    expect(updateCountryValidator.safeParse({ params: { id: 'nope' }, body: {} }).success).toBe(false);
  });
});

describe('destination validators', () => {
  it('quick-add takes name, type and country only', () => {
    expect(createDestinationQuickAddValidator.safeParse({ body: { name: 'Algarve', country_id: ID } }).success).toBe(true);
    expect(createDestinationQuickAddValidator.safeParse({ body: { name: 'Algarve', airport_ids: [ID] } }).success).toBe(false);
    expect(createDestinationQuickAddValidator.safeParse({ body: { name: 'Algarve', is_active: true } }).success).toBe(false);
  });

  it('accepts "" and null to clear the country and a list of airport ids', () => {
    expect(updateDestinationValidator.safeParse({ params: { id: ID }, body: { country_id: '' } }).success).toBe(true);
    expect(updateDestinationValidator.safeParse({ params: { id: ID }, body: { country_id: null } }).success).toBe(true);
    expect(updateDestinationValidator.safeParse({ params: { id: ID }, body: { airport_ids: [ID, OTHER] } }).success).toBe(true);
    expect(updateDestinationValidator.safeParse({ params: { id: ID }, body: { airport_ids: ['x'] } }).success).toBe(false);
    expect(createDestinationValidator.safeParse({ body: { name: 'A', country_id: 'bad' } }).success).toBe(false);
  });
});

describe('resort validators', () => {
  it('bounds transfer minutes and refuses it on quick-add', () => {
    expect(createResortValidator.safeParse({ body: { name: 'R', transfer_minutes: 45 } }).success).toBe(true);
    expect(createResortValidator.safeParse({ body: { name: 'R', transfer_minutes: -1 } }).success).toBe(false);
    expect(createResortValidator.safeParse({ body: { name: 'R', transfer_minutes: 1441 } }).success).toBe(false);
    expect(createResortValidator.safeParse({ body: { name: 'R', transfer_minutes: 1.5 } }).success).toBe(false);
    expect(createResortQuickAddValidator.safeParse({ body: { name: 'R', transfer_minutes: 45 } }).success).toBe(false);
    expect(updateResortValidator.safeParse({ params: { id: ID }, body: { transfer_minutes: null } }).success).toBe(true);
  });
});

describe('accommodation validators', () => {
  it('stars are 1 to 5 or null', () => {
    expect(updateAccommodationValidator.safeParse({ params: { id: ID }, body: { star_rating: 5 } }).success).toBe(true);
    expect(updateAccommodationValidator.safeParse({ params: { id: ID }, body: { star_rating: 0 } }).success).toBe(false);
    expect(updateAccommodationValidator.safeParse({ params: { id: ID }, body: { star_rating: 6 } }).success).toBe(false);
    expect(updateAccommodationValidator.safeParse({ params: { id: ID }, body: { star_rating: null } }).success).toBe(true);
  });

  it('takes board and room id lists on the full form only', () => {
    const body = { name: 'Hotel', board_basis_ids: [ID], room_type_ids: [OTHER] };
    expect(createAccommodationValidator.safeParse({ body }).success).toBe(true);
    expect(createAccommodationQuickAddValidator.safeParse({ body }).success).toBe(false);
    expect(createAccommodationQuickAddValidator.safeParse({ body: { name: 'Hotel', resorts_id: ID, description: 'x' } }).success).toBe(true);
    expect(updateAccommodationValidator.safeParse({ params: { id: ID }, body: { board_basis_ids: [] } }).success).toBe(true);
  });
});

describe('type validators', () => {
  it('board basis and room type quick-add send the name only', () => {
    expect(createBoardBasisQuickAddValidator.safeParse({ body: { type: 'All Inclusive' } }).success).toBe(true);
    expect(createBoardBasisQuickAddValidator.safeParse({ body: { type: 'All Inclusive', code: 'AI' } }).success).toBe(false);
    expect(createRoomTypeQuickAddValidator.safeParse({ body: { name: 'Double' } }).success).toBe(true);
    expect(createRoomTypeQuickAddValidator.safeParse({ body: { name: 'Double', is_active: false } }).success).toBe(false);
  });

  it('the full forms take code, description and the hide switch', () => {
    expect(createBoardBasisValidator.safeParse({ body: { type: 'HB', code: 'HB', description: 'Half board', is_active: true } }).success).toBe(true);
    expect(createRoomTypeValidator.safeParse({ body: { name: 'Suite', code: 'STE' } }).success).toBe(true);
    expect(createPackageTypeValidator.safeParse({ body: { name: 'Cruise Package', code: 'CRU', description: 'x' } }).success).toBe(true);
    expect(updateBoardBasisValidator.safeParse({ params: { id: ID }, body: { bogus: 1 } }).success).toBe(false);
    expect(updateRoomTypeValidator.safeParse({ params: { id: ID }, body: { is_active: 'no' } }).success).toBe(false);
    expect(updatePackageTypeValidator.safeParse({ params: { id: ID }, body: { code: 'X'.repeat(21) } }).success).toBe(false);
  });
});
