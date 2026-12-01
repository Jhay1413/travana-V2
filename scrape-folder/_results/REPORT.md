# Live import report

Generated 2026-12-01T04:31:33.207Z. OpenAI key present: true. Seed suppliers: 23.

## easyjet

- URL: www.easyjet.com/en/holidays/trade-portal/netherlands/amsterdam/amsterdam-city/zaan-hotel-amsterdam-zaandam  | sizes: text 19538, deepText 24905, flightsText 6000, apiJson 107525 | bookmarklet version: -

### easyjet - first import

- Supplier: easyjet (Easyjet); created=false; spec existed; specNeedsReview=true
- Message: Imported from Easyjet using an UNAPPROVED extraction spec
- aiFilled: (none)
- AI: key present; usage calls 0 {}; tokens prompt 0 / completion 0 / total 0; attempts {}; wall 21 ms
- Fallback planned: [package-holiday] (no fields)
- Slice lengths sent: (no slice built)
- Fallback answer source (cache hit = replayed, nothing spent): (model not called)
- Model answered: (model not called)
- Verified: (none)
- Rejected: (none)
- Validation (warn): 
  - NIGHTS_DERIVED_FROM_FLIGHTS [warn] no_of_nights: The page states no nights, so 4 was worked out from the flight dates - check it against the booking.

| Field | Value |
|---|---|
| package_type | package-holiday |
| tour_operator | Easyjet |
| accommodation | Zaan Hotel Amsterdam Zaandam |
| cruise_line | - |
| ship_name | - |
| cruise_title | - |
| country | Netherlands |
| destination | Amsterdam |
| resort | Amsterdam City |
| board_basis | Room Only |
| room_type | twin standard + twin deluxe + double deluxe |
| cabin_type | - |
| travel_date | 2026-12-27 |
| cruise_date | - |
| no_of_nights | 4 |
| adults | 2 |
| children | 0 |
| infants | 0 |
| sales_price | 794 |
| price_per_person | 397 |
| currency | GBP |
| itinerary days | 0 |
| images (hotel/room) | 17/0 |
| flights | 2 leg(s) |
|  | outbound: LTN (London Luton) -> AMS (Amsterdam) / dep 2026-12-27T20:10 / arr 2026-12-27T22:20 / EJU7832 |
|  | return: AMS (Amsterdam) -> LTN (London Luton) / dep 2026-12-31T20:20 / arr 2026-12-31T20:30 / EZY2520 |

Config after: hasSpec=true, fieldRules=18, specNeedsReview=true, generated in this run=false, repairCandidates={}, repairedFields=[], aiEmpty={}

<details><summary>Full quote</summary>

```json
{
  "source_url": "https://www.easyjet.com/en/holidays/trade-portal/netherlands/amsterdam/amsterdam-city/zaan-hotel-amsterdam-zaandam?ibf=true&to=31-12-2026&from=27-12-2026&dst=ALL&sAccId=&geog=ALL&flex=0&org=LGW,LTN,SEN,STN&aa=1&rooms=2&outId=E3ba9cb04c5c7a213ae7145d14e4a0b90&inId=Eae79efe16970766a626dfdcb8ee52392&accId=X9649971&packId=2196565114/2/3282/4&boardType=RO&offerRooms=2/TWN.ST!NRF.BAR%20RO%20NRF&transfer=&dtransfer=&isExt=1&lateRoomCheckout=0&theme=city",
  "scraped_at": "2026-12-01T04:31:22.053Z",
  "tour_operator": "Easyjet",
  "travel_date": "2026-12-27",
  "no_of_nights": 4,
  "adults": 2,
  "children": 0,
  "infants": 0,
  "sales_price": 794,
  "price_per_person": 397,
  "currency": "GBP",
  "discount": 0,
  "tourist_tax_total": 40,
  "promotion_code": "",
  "promotion_discount": 0,
  "country": "Netherlands",
  "destination": "Amsterdam",
  "resort": "Amsterdam City",
  "accommodation": "Zaan Hotel Amsterdam Zaandam",
  "quote_title": "Zaan Hotel Amsterdam Zaandam",
  "board_basis": "Room Only",
  "room_type": "twin standard + twin deluxe + double deluxe",
  "check_in_date_time": "2026-12-27",
  "transfer_type": "None",
  "hotel_description": "",
  "hotel_images": [
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_a_002.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_ro_013.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_r_004.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_r_006.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_ro_027.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_ro_028.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_ro_014.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_ro_030.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_ro_033.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_ro_034.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_ro_038.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_ro_009.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_r_010.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_r_011.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_r_017.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_r_016.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_r_009.jpg&w=3840&q=75"
  ],
  "room_images": [],
  "flights": [
    {
      "flight_number": "EJU7832",
      "flight_type": "outbound",
      "departing_airport": "LTN",
      "departing_airport_name": "London Luton",
      "departure_date_time": "2026-12-27T20:10",
      "arrival_airport": "AMS",
      "arrival_airport_name": "Amsterdam",
      "arrival_date_time": "2026-12-27T22:20"
    },
    {
      "flight_number": "EZY2520",
      "flight_type": "return",
      "departing_airport": "AMS",
      "departing_airport_name": "Amsterdam",
      "departure_date_time": "2026-12-31T20:20",
      "arrival_airport": "LTN",
      "arrival_airport_name": "London Luton",
      "arrival_date_time": "2026-12-31T20:30"
    }
  ],
  "transfers": [],
  "included_luggage": [],
  "star_rating": "",
  "review_score": null
}
```
</details>

### easyjet - second import (same capture)

- Supplier: easyjet (Easyjet); created=false; spec existed; specNeedsReview=true
- Message: Imported from Easyjet using an UNAPPROVED extraction spec
- aiFilled: (none)
- AI: key present; usage calls 0 {}; tokens prompt 0 / completion 0 / total 0; attempts {}; wall 6 ms
- Fallback planned: [package-holiday] (no fields)
- Slice lengths sent: (no slice built)
- Fallback answer source (cache hit = replayed, nothing spent): (model not called)
- Model answered: (model not called)
- Verified: (none)
- Rejected: (none)
- Validation (warn): 
  - NIGHTS_DERIVED_FROM_FLIGHTS [warn] no_of_nights: The page states no nights, so 4 was worked out from the flight dates - check it against the booking.

| Field | Value |
|---|---|
| package_type | package-holiday |
| tour_operator | Easyjet |
| accommodation | Zaan Hotel Amsterdam Zaandam |
| cruise_line | - |
| ship_name | - |
| cruise_title | - |
| country | Netherlands |
| destination | Amsterdam |
| resort | Amsterdam City |
| board_basis | Room Only |
| room_type | twin standard + twin deluxe + double deluxe |
| cabin_type | - |
| travel_date | 2026-12-27 |
| cruise_date | - |
| no_of_nights | 4 |
| adults | 2 |
| children | 0 |
| infants | 0 |
| sales_price | 794 |
| price_per_person | 397 |
| currency | GBP |
| itinerary days | 0 |
| images (hotel/room) | 17/0 |
| flights | 2 leg(s) |
|  | outbound: LTN (London Luton) -> AMS (Amsterdam) / dep 2026-12-27T20:10 / arr 2026-12-27T22:20 / EJU7832 |
|  | return: AMS (Amsterdam) -> LTN (London Luton) / dep 2026-12-31T20:20 / arr 2026-12-31T20:30 / EZY2520 |

Config after: hasSpec=true, fieldRules=18, specNeedsReview=true, generated in this run=false, repairCandidates={}, repairedFields=[], aiEmpty={}

<details><summary>Full quote</summary>

```json
{
  "source_url": "https://www.easyjet.com/en/holidays/trade-portal/netherlands/amsterdam/amsterdam-city/zaan-hotel-amsterdam-zaandam?ibf=true&to=31-12-2026&from=27-12-2026&dst=ALL&sAccId=&geog=ALL&flex=0&org=LGW,LTN,SEN,STN&aa=1&rooms=2&outId=E3ba9cb04c5c7a213ae7145d14e4a0b90&inId=Eae79efe16970766a626dfdcb8ee52392&accId=X9649971&packId=2196565114/2/3282/4&boardType=RO&offerRooms=2/TWN.ST!NRF.BAR%20RO%20NRF&transfer=&dtransfer=&isExt=1&lateRoomCheckout=0&theme=city",
  "scraped_at": "2026-12-01T04:31:22.073Z",
  "tour_operator": "Easyjet",
  "travel_date": "2026-12-27",
  "no_of_nights": 4,
  "adults": 2,
  "children": 0,
  "infants": 0,
  "sales_price": 794,
  "price_per_person": 397,
  "currency": "GBP",
  "discount": 0,
  "tourist_tax_total": 40,
  "promotion_code": "",
  "promotion_discount": 0,
  "country": "Netherlands",
  "destination": "Amsterdam",
  "resort": "Amsterdam City",
  "accommodation": "Zaan Hotel Amsterdam Zaandam",
  "quote_title": "Zaan Hotel Amsterdam Zaandam",
  "board_basis": "Room Only",
  "room_type": "twin standard + twin deluxe + double deluxe",
  "check_in_date_time": "2026-12-27",
  "transfer_type": "None",
  "hotel_description": "",
  "hotel_images": [
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_a_002.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_ro_013.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_r_004.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_r_006.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_ro_027.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_ro_028.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_ro_014.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_ro_030.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_ro_033.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_ro_034.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_ro_038.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_ro_009.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_r_010.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_r_011.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_r_017.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_r_016.jpg&w=3840&q=75",
    "https://www.easyjet.com/holidays/_next/image?url=https%3A%2F%2Fejh-web-prod-images.s3-eu-west-1.amazonaws.com%2Fhbg%2F649971%2Fsmall%2F649971a_hb_r_009.jpg&w=3840&q=75"
  ],
  "room_images": [],
  "flights": [
    {
      "flight_number": "EJU7832",
      "flight_type": "outbound",
      "departing_airport": "LTN",
      "departing_airport_name": "London Luton",
      "departure_date_time": "2026-12-27T20:10",
      "arrival_airport": "AMS",
      "arrival_airport_name": "Amsterdam",
      "arrival_date_time": "2026-12-27T22:20"
    },
    {
      "flight_number": "EZY2520",
      "flight_type": "return",
      "departing_airport": "AMS",
      "departing_airport_name": "Amsterdam",
      "departure_date_time": "2026-12-31T20:20",
      "arrival_airport": "LTN",
      "arrival_airport_name": "London Luton",
      "arrival_date_time": "2026-12-31T20:30"
    }
  ],
  "transfers": [],
  "included_luggage": [],
  "star_rating": "",
  "review_score": null
}
```
</details>

### Second pass vs first

```json
{
  "comparable": true,
  "changedQuoteFields": [],
  "specGeneratedFirst": false,
  "specGeneratedSecond": false,
  "aiFilledFirst": [],
  "aiFilledSecond": [],
  "aiCallsFirst": 0,
  "aiCallsSecond": 0,
  "aiAttemptsFirst": {},
  "aiAttemptsSecond": {},
  "repairCandidateCountsAfterFirst": {},
  "repairCandidateCountsAfterSecond": {},
  "repairedFieldsAfterSecond": [],
  "answerSourceFirst": [],
  "answerSourceSecond": [],
  "aiEmptyAfterFirst": {},
  "aiEmptyAfterSecond": {}
}
```

## jet2

- URL: trade.jet2holidays.com/beach/greece/corfu/agios-ioannis-corfu/valmar-corfu-by-louis-hotels  | sizes: text 20114, deepText 50853, flightsText 6000, apiJson 1609 | bookmarklet version: -

### jet2 - first import

- Supplier: jet2holidays (Jet2holidays); created=false; spec existed; specNeedsReview=true
- Message: Imported from Jet2holidays using an UNAPPROVED extraction spec
- aiFilled: (none)
- AI: key present; usage calls 0 {}; tokens prompt 0 / completion 0 / total 0; attempts {}; wall 7 ms
- Fallback planned: [package-holiday] (no fields)
- Slice lengths sent: (no slice built)
- Fallback answer source (cache hit = replayed, nothing spent): (model not called)
- Model answered: (model not called)
- Verified: (none)
- Rejected: (none)
- Validation (ok): no issues

| Field | Value |
|---|---|
| package_type | package-holiday |
| tour_operator | Jet2holidays |
| accommodation | Valmar Corfu by Louis Hotels |
| cruise_line | - |
| ship_name | - |
| cruise_title | - |
| country | Greece |
| destination | Corfu |
| resort | Agios Ioannis Corfu |
| board_basis | All Inclusive Plus |
| room_type | Superior room with Mountain View |
| cabin_type | - |
| travel_date | 2027-05-08 |
| cruise_date | - |
| no_of_nights | 7 |
| adults | 2 |
| children | 0 |
| infants | 0 |
| sales_price | 2058 |
| price_per_person | 1029 |
| currency | GBP |
| itinerary days | 0 |
| images (hotel/room) | 25/0 |
| flights | 2 leg(s) |
|  | outbound: NCL (Newcastle) -> CFU (Corfu) / dep 2027-05-08T06:45 / arr 2027-05-08T12:20 /  |
|  | return: CFU (Corfu) -> NCL (Newcastle) / dep 2027-05-15T13:10 / arr 2027-05-15T14:55 /  |

Config after: hasSpec=true, fieldRules=22, specNeedsReview=true, generated in this run=false, repairCandidates={}, repairedFields=[], aiEmpty={}

<details><summary>Full quote</summary>

```json
{
  "source_url": "https://trade.jet2holidays.com/beach/greece/corfu/agios-ioannis-corfu/valmar-corfu-by-louis-hotels?duration=7&airport=5&date=08-05-2027&occupancy=r2c&board=8&oflight=1478374&iflight=1478377&rooms=105774&gtmsearchtype=Smart%20Search&smartsearchid=58e653ab-80e5-4955-bb1b-c454e8a14bff",
  "scraped_at": "2026-12-01T04:31:22.082Z",
  "tour_operator": "Jet2holidays",
  "travel_date": "2027-05-08",
  "no_of_nights": 7,
  "adults": 2,
  "children": 0,
  "infants": 0,
  "sales_price": 2058,
  "price_per_person": 1029,
  "currency": "GBP",
  "discount": 0,
  "tourist_tax_total": 88,
  "promotion_code": "",
  "promotion_discount": 0,
  "country": "Greece",
  "destination": "Corfu",
  "resort": "Agios Ioannis Corfu",
  "accommodation": "Valmar Corfu by Louis Hotels",
  "quote_title": "Valmar Corfu by Louis Hotels",
  "board_basis": "All Inclusive Plus",
  "room_type": "Superior room with Mountain View",
  "check_in_date_time": "2027-05-08",
  "transfer_type": "Shared Transfer",
  "hotel_description": "",
  "hotel_images": [
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_60?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotel_0725_87?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_57?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_58?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotel_0725_89?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_62?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_61?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_01?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_06?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_25?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_valmar-corfu-by-louis-hotels_210526_02-1?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_valmar-corfu-by-louis-hotels_210526_04-1?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_48?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_32?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_54?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_49?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_53?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_50?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_51?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_52?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_55?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_56?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_28?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_59?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_36?wid=1200"
  ],
  "room_images": [],
  "flights": [
    {
      "flight_number": "",
      "flight_type": "outbound",
      "departing_airport": "NCL",
      "departing_airport_name": "Newcastle",
      "departure_date_time": "2027-05-08T06:45",
      "arrival_airport": "CFU",
      "arrival_airport_name": "Corfu",
      "arrival_date_time": "2027-05-08T12:20"
    },
    {
      "flight_number": "",
      "flight_type": "return",
      "departing_airport": "CFU",
      "departing_airport_name": "Corfu",
      "departure_date_time": "2027-05-15T13:10",
      "arrival_airport": "NCL",
      "arrival_airport_name": "Newcastle",
      "arrival_date_time": "2027-05-15T14:55"
    }
  ],
  "transfers": [
    {
      "tour_operator": "Jet2holidays",
      "note": "Shared Transfer",
      "cost": 0,
      "is_included_in_package": true
    }
  ],
  "included_luggage": [
    "22 × baggage into one ATOL",
    "22 × baggage and hire car are all included to make things easier for you",
    "25 × baggage and private hotel transfers",
    "22 × baggage are all included",
    "22 × baggage included in your ATOL",
    "22 × baggage and car hire is all included in the price",
    "25 × baggage and private hotel transfers in one perfect package",
    "22 × baggage all included",
    "22 × baggage and car hire all included in one package",
    "25 × baggage and private hotel transfers all included",
    "10 × hand luggage",
    "22 × baggage"
  ],
  "star_rating": "5",
  "review_score": 4.4
}
```
</details>

### jet2 - second import (same capture)

- Supplier: jet2holidays (Jet2holidays); created=false; spec existed; specNeedsReview=true
- Message: Imported from Jet2holidays using an UNAPPROVED extraction spec
- aiFilled: (none)
- AI: key present; usage calls 0 {}; tokens prompt 0 / completion 0 / total 0; attempts {}; wall 4 ms
- Fallback planned: [package-holiday] (no fields)
- Slice lengths sent: (no slice built)
- Fallback answer source (cache hit = replayed, nothing spent): (model not called)
- Model answered: (model not called)
- Verified: (none)
- Rejected: (none)
- Validation (ok): no issues

| Field | Value |
|---|---|
| package_type | package-holiday |
| tour_operator | Jet2holidays |
| accommodation | Valmar Corfu by Louis Hotels |
| cruise_line | - |
| ship_name | - |
| cruise_title | - |
| country | Greece |
| destination | Corfu |
| resort | Agios Ioannis Corfu |
| board_basis | All Inclusive Plus |
| room_type | Superior room with Mountain View |
| cabin_type | - |
| travel_date | 2027-05-08 |
| cruise_date | - |
| no_of_nights | 7 |
| adults | 2 |
| children | 0 |
| infants | 0 |
| sales_price | 2058 |
| price_per_person | 1029 |
| currency | GBP |
| itinerary days | 0 |
| images (hotel/room) | 25/0 |
| flights | 2 leg(s) |
|  | outbound: NCL (Newcastle) -> CFU (Corfu) / dep 2027-05-08T06:45 / arr 2027-05-08T12:20 /  |
|  | return: CFU (Corfu) -> NCL (Newcastle) / dep 2027-05-15T13:10 / arr 2027-05-15T14:55 /  |

Config after: hasSpec=true, fieldRules=22, specNeedsReview=true, generated in this run=false, repairCandidates={}, repairedFields=[], aiEmpty={}

<details><summary>Full quote</summary>

```json
{
  "source_url": "https://trade.jet2holidays.com/beach/greece/corfu/agios-ioannis-corfu/valmar-corfu-by-louis-hotels?duration=7&airport=5&date=08-05-2027&occupancy=r2c&board=8&oflight=1478374&iflight=1478377&rooms=105774&gtmsearchtype=Smart%20Search&smartsearchid=58e653ab-80e5-4955-bb1b-c454e8a14bff",
  "scraped_at": "2026-12-01T04:31:22.089Z",
  "tour_operator": "Jet2holidays",
  "travel_date": "2027-05-08",
  "no_of_nights": 7,
  "adults": 2,
  "children": 0,
  "infants": 0,
  "sales_price": 2058,
  "price_per_person": 1029,
  "currency": "GBP",
  "discount": 0,
  "tourist_tax_total": 88,
  "promotion_code": "",
  "promotion_discount": 0,
  "country": "Greece",
  "destination": "Corfu",
  "resort": "Agios Ioannis Corfu",
  "accommodation": "Valmar Corfu by Louis Hotels",
  "quote_title": "Valmar Corfu by Louis Hotels",
  "board_basis": "All Inclusive Plus",
  "room_type": "Superior room with Mountain View",
  "check_in_date_time": "2027-05-08",
  "transfer_type": "Shared Transfer",
  "hotel_description": "",
  "hotel_images": [
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_60?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotel_0725_87?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_57?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_58?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotel_0725_89?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_62?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_61?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_01?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_06?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_25?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_valmar-corfu-by-louis-hotels_210526_02-1?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_valmar-corfu-by-louis-hotels_210526_04-1?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_48?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_32?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_54?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_49?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_53?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_50?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_51?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_52?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_55?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_56?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_28?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_59?wid=1200",
    "https://media.jet2.com/is/image/jet2/CFU_85333_Valmar_Corfu_by_Louis_Hotels_0725_36?wid=1200"
  ],
  "room_images": [],
  "flights": [
    {
      "flight_number": "",
      "flight_type": "outbound",
      "departing_airport": "NCL",
      "departing_airport_name": "Newcastle",
      "departure_date_time": "2027-05-08T06:45",
      "arrival_airport": "CFU",
      "arrival_airport_name": "Corfu",
      "arrival_date_time": "2027-05-08T12:20"
    },
    {
      "flight_number": "",
      "flight_type": "return",
      "departing_airport": "CFU",
      "departing_airport_name": "Corfu",
      "departure_date_time": "2027-05-15T13:10",
      "arrival_airport": "NCL",
      "arrival_airport_name": "Newcastle",
      "arrival_date_time": "2027-05-15T14:55"
    }
  ],
  "transfers": [
    {
      "tour_operator": "Jet2holidays",
      "note": "Shared Transfer",
      "cost": 0,
      "is_included_in_package": true
    }
  ],
  "included_luggage": [
    "22 × baggage into one ATOL",
    "22 × baggage and hire car are all included to make things easier for you",
    "25 × baggage and private hotel transfers",
    "22 × baggage are all included",
    "22 × baggage included in your ATOL",
    "22 × baggage and car hire is all included in the price",
    "25 × baggage and private hotel transfers in one perfect package",
    "22 × baggage all included",
    "22 × baggage and car hire all included in one package",
    "25 × baggage and private hotel transfers all included",
    "10 × hand luggage",
    "22 × baggage"
  ],
  "star_rating": "5",
  "review_score": 4.4
}
```
</details>

### Second pass vs first

```json
{
  "comparable": true,
  "changedQuoteFields": [],
  "specGeneratedFirst": false,
  "specGeneratedSecond": false,
  "aiFilledFirst": [],
  "aiFilledSecond": [],
  "aiCallsFirst": 0,
  "aiCallsSecond": 0,
  "aiAttemptsFirst": {},
  "aiAttemptsSecond": {},
  "repairCandidateCountsAfterFirst": {},
  "repairCandidateCountsAfterSecond": {},
  "repairedFieldsAfterSecond": [],
  "answerSourceFirst": [],
  "answerSourceSecond": [],
  "aiEmptyAfterFirst": {},
  "aiEmptyAfterSecond": {}
}
```

## tui-cruse

- URL: retailagents.tui.co.uk/retail/cruise/bookitineraries/Canarian-Flavours-Atlantic-Islands-101844-101848  | sizes: text 13969, deepText 53576, flightsText 6000, apiJson 4 | bookmarklet version: -

### tui-cruse - first import

- Supplier: tui-cruise (TUI Cruises (Marella)); created=false; spec GENERATED; specNeedsReview=true
- Generated spec: 18 field rules, packageType=cruise, wait kept=true
- Message: Learned an extraction spec for "TUI Cruises (Marella)" from this page. Some fields were read by AI from the page - check them.
- aiFilled: ship_name
- AI: key present; usage calls 1 {"scraper_fields":1}; tokens prompt 924 / completion 51 / total 0; attempts {"generateSpecFromDom":1,"extractFields":1}; wall 10108 ms
- Fallback planned: [cruise] ship_name
- Slice lengths sent: 1848 (+itinerary window 0)
- Fallback answer source (cache hit = replayed, nothing spent): cache=miss (model asked)
- Model answered: ship_name
- Verified: ship_name=Marella Discovery 2
- Rejected: (none)
- Validation (ok): no issues

| Field | Value |
|---|---|
| package_type | cruise |
| tour_operator | TUI |
| accommodation | Canarian Flavours followed by Atlantic Islands |
| cruise_line | Marella Cruises |
| ship_name | Marella Discovery 2 |
| cruise_title | Canarian Flavours followed by Atlantic Islands |
| country | - |
| destination | - |
| resort | - |
| board_basis | All Inclusive |
| room_type | - |
| cabin_type | outside cabin |
| travel_date | 2027-01-01 |
| cruise_date | 2027-01-01 |
| no_of_nights | 14 |
| adults | 2 |
| children | 0 |
| infants | 0 |
| sales_price | 3810 |
| price_per_person | 1905 |
| currency | GBP |
| itinerary days | 15 |
| images (hotel/room) | 25/0 |
| flights | 2 leg(s) |
|  | outbound: NCL (Newcastle) -> TFS (Tenerife South) / dep 2027-01-01T14:45 / arr 2027-01-01T19:30 /  |
|  | return: TFS (Tenerife South) -> NCL (Newcastle) / dep 2027-01-15T20:05 / arr 2027-01-16T00:40 /  |

Config after: hasSpec=true, fieldRules=18, specNeedsReview=true, generated in this run=true, repairCandidates={}, repairedFields=[], aiEmpty={}

<details><summary>Full quote</summary>

```json
{
  "source_url": "https://retailagents.tui.co.uk/retail/cruise/bookitineraries/Canarian-Flavours-Atlantic-Islands-101844-101848?itineraryCodeOne=101844&itineraryCodeTwo=101848&shipCode=150013&mc=false&isMCTracs=false&isStayBefore=false&cruiseDuration=14&duration=8-14&noOfAdults=2&noOfChildren=0&childrenAge=&from[]=NCL:Airport&flexibility=false&noOfSeniors=0&when=01-01-2027&sailingDate=01Jan27&to[]=L34386:CruiseArea&packageId=17988147000001798831800000FR41618000435000001800060000000FR41710184272429819161018421018481798761600000ZO03ZO03&index=1&brandType=null&addAStay=0&dp=NCL&bb=AI&cabinOnly=false&room=&mcId=101842|T&searchVariant=BACK_BACK_ATCOM",
  "scraped_at": "2026-12-01T04:31:30.419Z",
  "tour_operator": "TUI",
  "travel_date": "2027-01-01",
  "no_of_nights": 14,
  "adults": 2,
  "children": 0,
  "infants": 0,
  "sales_price": 3810,
  "price_per_person": 1905,
  "currency": "GBP",
  "discount": 0,
  "tourist_tax_total": 0,
  "promotion_code": "",
  "promotion_discount": 0,
  "country": "",
  "destination": "",
  "resort": "",
  "accommodation": "Canarian Flavours followed by Atlantic Islands",
  "quote_title": "Canarian Flavours followed by Atlantic Islands",
  "board_basis": "All Inclusive",
  "room_type": "",
  "check_in_date_time": "2027-01-01",
  "transfer_type": "None",
  "hotel_description": "",
  "hotel_images": [
    "https://content.tui.co.uk/adamtui/2024_4/18_15/45c09fa8-a22c-410c-aef9-b15600fc5a29/LOC_000158_shutterstock_1934496146WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2016_12/21_10/598aaa02-5900-4449-a348-a6e300aaee81/LIB_SHU_16_F0406WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.resize(height:608)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2022_5/17_10/7ae12158-a595-469b-b453-ae9800afd4fe/LOC_001610_shutterstock_1264128199WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2017_10/12_9/5992c13a-6592-4880-a239-a80a00977876/CRU_DIS2_17_F040_NEWWebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.resize(height:608)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2023_1/3_9/a415d2d9-70b3-4792-8b64-af7f009a26b3/MARELLA_BRAND_22_F113WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2023_1/3_9/6f2792d6-d93f-427a-aa6c-af7f00994e01/MARELLA_BRAND_22_F014WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2019_12/10_12/d60b469d-37c9-4273-8385-ab1f00ca722f/ACC_150015_CRU_EXPLORER2_F208_Kora_LaWebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2016_11/8_22/e6f60bf1-4633-4ceb-af53-a6b80173888f/CRU_DIS_16_F119WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2023_1/3_9/b528e119-4b4b-4928-bc77-af7f00999d2b/MARELLA_BRAND_22_F049WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2017_8/14_10/e1246951-2216-4862-9981-a7cf00b53e52/CRU_DIS2_17_F070WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2023_1/3_9/da87c49b-607d-4976-a58f-af7f009966dd/MARELLA_BRAND_22_F026WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2022_10/6_14/8e43e1b8-5744-4174-adc6-af2600f2113a/ACC_150013_CRU_DISC2_22_F001_GLASSHOUSEWebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2017_5/30_9/461b4f14-ce67-4679-aba4-a7830096c381/CRU_DIS2_17_F99_BALCABWebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2025_7/23_13/491ec64c-dd16-4de0-80fb-b32300d67773/MARELLA_PRODUCT_25_028_SPA_TERRACEWebOriginalCompressed.jpg?i10c=img.resize(width:1080);img.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2020_2/13_9/09c26058-8268-4f1b-924e-ab60009a2bee/LOC_001673_shutterstock_362881556WebOriginalCompressed.jpg?i10c=img.resize(width:1080);img.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2016_9/27_18/b60775bb-57db-447b-88e9-a68e01337067/LIB_TSK_13_F053_RFWebOriginalCompressed.jpg?i10c=img.resize(width:1080);img.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2022_4/7_10/43a72c2c-e630-4c7d-ae72-ae7000aa3724/LOC_002639_shutterstock_1581877024WebOriginalCompressed.jpg?i10c=img.resize(width:1080);img.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2026_4/29_11/fc639e55-a62c-4b44-8b3f-b43b00c01f24/ACC_992332_AdobeStock_1573677076_ENTWebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2016_10/1_11/2bf5fa5a-c59c-4924-8912-a69200b8e65e/LZR_EXC_F205WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2019_6/28_11/bf28feec-5db9-4047-8c47-aa7a00b9baff/LOC_002112_MOR_AGD_F336WebOriginalCompressed.jpg?i10c=img.resize(width:1080);img.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2016_9/23_4/f76eaee6-6017-427a-a2a5-a68a0042c31c/MOR_MAR_F055WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2022_4/11_13/0d4fa085-8d38-4c6a-b0fb-ae7400e4dc10/LOC_000158_shutterstock_351479555WebOriginalCompressed.jpg?i10c=img.resize(width:1080);img.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2016_9/21_9/ef3969e8-85b7-406d-962e-a6880098a9e6/TUR_EXC_F016WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2016_9/27_3/a0ae8902-e5af-4c1c-84de-a68e003fdb10/MAD_FUN_F006WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2016_9/30_13/d421576d-4113-46a2-8505-a69100dc3626/LIB_SHU_15_F0063WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)"
  ],
  "room_images": [],
  "flights": [
    {
      "flight_number": "",
      "flight_type": "outbound",
      "departing_airport": "NCL",
      "departing_airport_name": "Newcastle",
      "departure_date_time": "2027-01-01T14:45",
      "arrival_airport": "TFS",
      "arrival_airport_name": "Tenerife South",
      "arrival_date_time": "2027-01-01T19:30"
    },
    {
      "flight_number": "",
      "flight_type": "return",
      "departing_airport": "TFS",
      "departing_airport_name": "Tenerife South",
      "departure_date_time": "2027-01-15T20:05",
      "arrival_airport": "NCL",
      "arrival_airport_name": "Newcastle",
      "arrival_date_time": "2027-01-16T00:40"
    }
  ],
  "transfers": [],
  "included_luggage": [],
  "star_rating": "",
  "review_score": null,
  "cruise_line": "Marella Cruises",
  "ship_name": "Marella Discovery 2",
  "cruise_date": "2027-01-01",
  "cruise_title": "Canarian Flavours followed by Atlantic Islands",
  "embarkation": "Santa Cruz de Tenerife, Tenerife",
  "cabin_type": "outside cabin",
  "cabin_number": "2",
  "cruise_only": false,
  "cruise_extras": "",
  "itinerary": [
    {
      "day": 1,
      "description": "Santa Cruz de Tenerife, Tenerife",
      "sub_description": "Departs: 23:00"
    },
    {
      "day": 2,
      "description": "Las Palmas, Gran Canaria",
      "sub_description": "Time in port: 08:00 - 22:00"
    },
    {
      "day": 3,
      "description": "Arrecife, Lanzarote",
      "sub_description": "Time in port: 08:00 - 17:00"
    },
    {
      "day": 4,
      "description": "Agadir, Morocco",
      "sub_description": "Time in port: 09:00 - 18:00"
    },
    {
      "day": 5,
      "description": "at sea..."
    },
    {
      "day": 6,
      "description": "Funchal, Madeira",
      "sub_description": "Time in port: 08:00 - 18:00"
    },
    {
      "day": 7,
      "description": "Santa Cruz de La Palma, La Palma",
      "sub_description": "Time in port: 12:00 - 19:00"
    },
    {
      "day": 8,
      "description": "Santa Cruz de Tenerife, Tenerife",
      "sub_description": "Time in port: 23:00"
    },
    {
      "day": 9,
      "description": "Las Palmas, Gran Canaria",
      "sub_description": "Time in port: 08:00 - 22:00"
    },
    {
      "day": 10,
      "description": "Arrecife, Lanzarote",
      "sub_description": "Time in port: 09:00 - 18:00"
    },
    {
      "day": 11,
      "description": "Puerto del Rosario, Fuerteventura",
      "sub_description": "Time in port: 08:00 - 17:00"
    },
    {
      "day": 12,
      "description": "at sea..."
    },
    {
      "day": 13,
      "description": "Funchal, Madeira",
      "sub_description": "Time in port: 08:00 - 18:00"
    },
    {
      "day": 14,
      "description": "Santa Cruz de La Palma, La Palma",
      "sub_description": "Time in port: 12:00 - 18:00"
    },
    {
      "day": 15,
      "description": "Santa Cruz de Tenerife, Tenerife",
      "sub_description": "Arrive in Port: 07:00"
    }
  ],
  "debarkation": "Santa Cruz de Tenerife, Tenerife"
}
```
</details>

### tui-cruse - second import (same capture)

- Supplier: tui-cruise (TUI Cruises (Marella)); created=false; spec existed; specNeedsReview=true
- Message: Imported from TUI Cruises (Marella) using an UNAPPROVED extraction spec. Some fields were read by AI from the page - check them.
- aiFilled: ship_name
- AI: key present; usage calls 0 {}; tokens prompt 0 / completion 0 / total 0; attempts {"extractFields":1}; wall 12 ms
- Fallback planned: [cruise] ship_name
- Slice lengths sent: 1848 (+itinerary window 0)
- Fallback answer source (cache hit = replayed, nothing spent): cache=hit
- Model answered: ship_name
- Verified: ship_name=Marella Discovery 2
- Rejected: (none)
- Validation (ok): no issues

| Field | Value |
|---|---|
| package_type | cruise |
| tour_operator | TUI |
| accommodation | Canarian Flavours followed by Atlantic Islands |
| cruise_line | Marella Cruises |
| ship_name | Marella Discovery 2 |
| cruise_title | Canarian Flavours followed by Atlantic Islands |
| country | - |
| destination | - |
| resort | - |
| board_basis | All Inclusive |
| room_type | - |
| cabin_type | outside cabin |
| travel_date | 2027-01-01 |
| cruise_date | 2027-01-01 |
| no_of_nights | 14 |
| adults | 2 |
| children | 0 |
| infants | 0 |
| sales_price | 3810 |
| price_per_person | 1905 |
| currency | GBP |
| itinerary days | 15 |
| images (hotel/room) | 25/0 |
| flights | 2 leg(s) |
|  | outbound: NCL (Newcastle) -> TFS (Tenerife South) / dep 2027-01-01T14:45 / arr 2027-01-01T19:30 /  |
|  | return: TFS (Tenerife South) -> NCL (Newcastle) / dep 2027-01-15T20:05 / arr 2027-01-16T00:40 /  |

Config after: hasSpec=true, fieldRules=18, specNeedsReview=true, generated in this run=true, repairCandidates={}, repairedFields=[], aiEmpty={}

<details><summary>Full quote</summary>

```json
{
  "source_url": "https://retailagents.tui.co.uk/retail/cruise/bookitineraries/Canarian-Flavours-Atlantic-Islands-101844-101848?itineraryCodeOne=101844&itineraryCodeTwo=101848&shipCode=150013&mc=false&isMCTracs=false&isStayBefore=false&cruiseDuration=14&duration=8-14&noOfAdults=2&noOfChildren=0&childrenAge=&from[]=NCL:Airport&flexibility=false&noOfSeniors=0&when=01-01-2027&sailingDate=01Jan27&to[]=L34386:CruiseArea&packageId=17988147000001798831800000FR41618000435000001800060000000FR41710184272429819161018421018481798761600000ZO03ZO03&index=1&brandType=null&addAStay=0&dp=NCL&bb=AI&cabinOnly=false&room=&mcId=101842|T&searchVariant=BACK_BACK_ATCOM",
  "scraped_at": "2026-12-01T04:31:32.204Z",
  "tour_operator": "TUI",
  "travel_date": "2027-01-01",
  "no_of_nights": 14,
  "adults": 2,
  "children": 0,
  "infants": 0,
  "sales_price": 3810,
  "price_per_person": 1905,
  "currency": "GBP",
  "discount": 0,
  "tourist_tax_total": 0,
  "promotion_code": "",
  "promotion_discount": 0,
  "country": "",
  "destination": "",
  "resort": "",
  "accommodation": "Canarian Flavours followed by Atlantic Islands",
  "quote_title": "Canarian Flavours followed by Atlantic Islands",
  "board_basis": "All Inclusive",
  "room_type": "",
  "check_in_date_time": "2027-01-01",
  "transfer_type": "None",
  "hotel_description": "",
  "hotel_images": [
    "https://content.tui.co.uk/adamtui/2024_4/18_15/45c09fa8-a22c-410c-aef9-b15600fc5a29/LOC_000158_shutterstock_1934496146WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2016_12/21_10/598aaa02-5900-4449-a348-a6e300aaee81/LIB_SHU_16_F0406WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.resize(height:608)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2022_5/17_10/7ae12158-a595-469b-b453-ae9800afd4fe/LOC_001610_shutterstock_1264128199WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2017_10/12_9/5992c13a-6592-4880-a239-a80a00977876/CRU_DIS2_17_F040_NEWWebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.resize(height:608)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2023_1/3_9/a415d2d9-70b3-4792-8b64-af7f009a26b3/MARELLA_BRAND_22_F113WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2023_1/3_9/6f2792d6-d93f-427a-aa6c-af7f00994e01/MARELLA_BRAND_22_F014WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2019_12/10_12/d60b469d-37c9-4273-8385-ab1f00ca722f/ACC_150015_CRU_EXPLORER2_F208_Kora_LaWebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2016_11/8_22/e6f60bf1-4633-4ceb-af53-a6b80173888f/CRU_DIS_16_F119WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2023_1/3_9/b528e119-4b4b-4928-bc77-af7f00999d2b/MARELLA_BRAND_22_F049WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2017_8/14_10/e1246951-2216-4862-9981-a7cf00b53e52/CRU_DIS2_17_F070WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2023_1/3_9/da87c49b-607d-4976-a58f-af7f009966dd/MARELLA_BRAND_22_F026WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2022_10/6_14/8e43e1b8-5744-4174-adc6-af2600f2113a/ACC_150013_CRU_DISC2_22_F001_GLASSHOUSEWebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2017_5/30_9/461b4f14-ce67-4679-aba4-a7830096c381/CRU_DIS2_17_F99_BALCABWebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2025_7/23_13/491ec64c-dd16-4de0-80fb-b32300d67773/MARELLA_PRODUCT_25_028_SPA_TERRACEWebOriginalCompressed.jpg?i10c=img.resize(width:1080);img.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2020_2/13_9/09c26058-8268-4f1b-924e-ab60009a2bee/LOC_001673_shutterstock_362881556WebOriginalCompressed.jpg?i10c=img.resize(width:1080);img.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2016_9/27_18/b60775bb-57db-447b-88e9-a68e01337067/LIB_TSK_13_F053_RFWebOriginalCompressed.jpg?i10c=img.resize(width:1080);img.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2022_4/7_10/43a72c2c-e630-4c7d-ae72-ae7000aa3724/LOC_002639_shutterstock_1581877024WebOriginalCompressed.jpg?i10c=img.resize(width:1080);img.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2026_4/29_11/fc639e55-a62c-4b44-8b3f-b43b00c01f24/ACC_992332_AdobeStock_1573677076_ENTWebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2016_10/1_11/2bf5fa5a-c59c-4924-8912-a69200b8e65e/LZR_EXC_F205WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2019_6/28_11/bf28feec-5db9-4047-8c47-aa7a00b9baff/LOC_002112_MOR_AGD_F336WebOriginalCompressed.jpg?i10c=img.resize(width:1080);img.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2016_9/23_4/f76eaee6-6017-427a-a2a5-a68a0042c31c/MOR_MAR_F055WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2022_4/11_13/0d4fa085-8d38-4c6a-b0fb-ae7400e4dc10/LOC_000158_shutterstock_351479555WebOriginalCompressed.jpg?i10c=img.resize(width:1080);img.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2016_9/21_9/ef3969e8-85b7-406d-962e-a6880098a9e6/TUR_EXC_F016WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2016_9/27_3/a0ae8902-e5af-4c1c-84de-a68e003fdb10/MAD_FUN_F006WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)",
    "https://content.tui.co.uk/adamtui/2016_9/30_13/d421576d-4113-46a2-8505-a69100dc3626/LIB_SHU_15_F0063WebOriginalCompressed.jpg?i10c=img.resize(width:1080)%3Bimg.crop(width:1080%2Cheight:608)"
  ],
  "room_images": [],
  "flights": [
    {
      "flight_number": "",
      "flight_type": "outbound",
      "departing_airport": "NCL",
      "departing_airport_name": "Newcastle",
      "departure_date_time": "2027-01-01T14:45",
      "arrival_airport": "TFS",
      "arrival_airport_name": "Tenerife South",
      "arrival_date_time": "2027-01-01T19:30"
    },
    {
      "flight_number": "",
      "flight_type": "return",
      "departing_airport": "TFS",
      "departing_airport_name": "Tenerife South",
      "departure_date_time": "2027-01-15T20:05",
      "arrival_airport": "NCL",
      "arrival_airport_name": "Newcastle",
      "arrival_date_time": "2027-01-16T00:40"
    }
  ],
  "transfers": [],
  "included_luggage": [],
  "star_rating": "",
  "review_score": null,
  "cruise_line": "Marella Cruises",
  "ship_name": "Marella Discovery 2",
  "cruise_date": "2027-01-01",
  "cruise_title": "Canarian Flavours followed by Atlantic Islands",
  "embarkation": "Santa Cruz de Tenerife, Tenerife",
  "cabin_type": "outside cabin",
  "cabin_number": "2",
  "cruise_only": false,
  "cruise_extras": "",
  "itinerary": [
    {
      "day": 1,
      "description": "Santa Cruz de Tenerife, Tenerife",
      "sub_description": "Departs: 23:00"
    },
    {
      "day": 2,
      "description": "Las Palmas, Gran Canaria",
      "sub_description": "Time in port: 08:00 - 22:00"
    },
    {
      "day": 3,
      "description": "Arrecife, Lanzarote",
      "sub_description": "Time in port: 08:00 - 17:00"
    },
    {
      "day": 4,
      "description": "Agadir, Morocco",
      "sub_description": "Time in port: 09:00 - 18:00"
    },
    {
      "day": 5,
      "description": "at sea..."
    },
    {
      "day": 6,
      "description": "Funchal, Madeira",
      "sub_description": "Time in port: 08:00 - 18:00"
    },
    {
      "day": 7,
      "description": "Santa Cruz de La Palma, La Palma",
      "sub_description": "Time in port: 12:00 - 19:00"
    },
    {
      "day": 8,
      "description": "Santa Cruz de Tenerife, Tenerife",
      "sub_description": "Time in port: 23:00"
    },
    {
      "day": 9,
      "description": "Las Palmas, Gran Canaria",
      "sub_description": "Time in port: 08:00 - 22:00"
    },
    {
      "day": 10,
      "description": "Arrecife, Lanzarote",
      "sub_description": "Time in port: 09:00 - 18:00"
    },
    {
      "day": 11,
      "description": "Puerto del Rosario, Fuerteventura",
      "sub_description": "Time in port: 08:00 - 17:00"
    },
    {
      "day": 12,
      "description": "at sea..."
    },
    {
      "day": 13,
      "description": "Funchal, Madeira",
      "sub_description": "Time in port: 08:00 - 18:00"
    },
    {
      "day": 14,
      "description": "Santa Cruz de La Palma, La Palma",
      "sub_description": "Time in port: 12:00 - 18:00"
    },
    {
      "day": 15,
      "description": "Santa Cruz de Tenerife, Tenerife",
      "sub_description": "Arrive in Port: 07:00"
    }
  ],
  "debarkation": "Santa Cruz de Tenerife, Tenerife"
}
```
</details>

### Second pass vs first

```json
{
  "comparable": true,
  "changedQuoteFields": [],
  "specGeneratedFirst": true,
  "specGeneratedSecond": false,
  "aiFilledFirst": [
    "ship_name"
  ],
  "aiFilledSecond": [
    "ship_name"
  ],
  "aiCallsFirst": 1,
  "aiCallsSecond": 0,
  "aiAttemptsFirst": {
    "generateSpecFromDom": 1,
    "extractFields": 1
  },
  "aiAttemptsSecond": {
    "extractFields": 1
  },
  "repairCandidateCountsAfterFirst": {},
  "repairCandidateCountsAfterSecond": {},
  "repairedFieldsAfterSecond": [],
  "answerSourceFirst": [
    "answered"
  ],
  "answerSourceSecond": [
    "cached"
  ],
  "aiEmptyAfterFirst": {},
  "aiEmptyAfterSecond": {}
}
```

## tui-holiday

- URL: retailagents.tui.co.uk/retail/bookaccommodation  | sizes: text 6901, deepText 17140, flightsText 6000, apiJson 96093 | bookmarklet version: -

### tui-holiday - first import

- Supplier: tui (Tui); created=false; spec existed; specNeedsReview=true
- Message: Imported from Tui using an UNAPPROVED extraction spec. Some fields were read by AI from the page - check them.
- aiFilled: sales_price, price_per_person
- AI: key present; usage calls 1 {"scraper_fields":1}; tokens prompt 1208 / completion 45 / total 0; attempts {"extractFields":1}; wall 974 ms
- Fallback planned: [package-holiday] sales_price, price_per_person
- Slice lengths sent: 2233 (+itinerary window 0)
- Fallback answer source (cache hit = replayed, nothing spent): cache=miss (model asked)
- Model answered: sales_price, price_per_person
- Verified: sales_price=1151.6, price_per_person=575.8
- Rejected: (none)
- Validation (ok): no issues

| Field | Value |
|---|---|
| package_type | package-holiday |
| tour_operator | TUI |
| accommodation | New W Hotel |
| cruise_line | - |
| ship_name | - |
| cruise_title | - |
| country | Albania |
| destination | Tirana |
| resort | Tirana |
| board_basis | Bed and Breakfast |
| room_type | Double Standard Room |
| cabin_type | - |
| travel_date | 2026-12-24 |
| cruise_date | - |
| no_of_nights | 7 |
| adults | 2 |
| children | 0 |
| infants | 0 |
| sales_price | 1151.6 |
| price_per_person | 575.8 |
| currency | GBP |
| itinerary days | 0 |
| images (hotel/room) | 23/0 |
| flights | 2 leg(s) |
|  | outbound: LGW (London Gatwick) -> TIA (Tirana International) / dep 2026-12-24T05:00 / arr 2026-12-24T09:00 / W95703 |
|  | return: TIA (Tirana International) -> LGW (London Gatwick) / dep 2026-12-31T09:45 / arr 2026-12-31T11:55 / W95704 |

Config after: hasSpec=true, fieldRules=20, specNeedsReview=true, generated in this run=false, repairCandidates={"sales_price":1}, repairedFields=[], aiEmpty={}

<details><summary>Full quote</summary>

```json
{
  "source_url": "https://retailagents.tui.co.uk/retail/bookaccommodation?productCode=202061&tab=overview&noOfAdults=2&noOfChildren=0&childrenAge=&duration=7&flexibleDays=7&airports%5B%5D=LGW&flexibility=true&noOfSeniors=0&when=24-12-2026&pkg=8477085176/3/357/7&tra_o=Eb7e3d23777613d545aed4b06e2b0fcec&tra_i=E462d4953a55e57511cd92455894590d0&units%5B%5D=ALB:COUNTRY&packageId=202061A104367117980704000001798070400000W9570317986752000001798675200000W9570429587896-0243-4d98-8503-6d2d2ed291208477085176/3/357/7&index=2&multiSelect=true&brandType=T&bb=BB&room=&isVilla=false&searchType=search&durationCode=7115&rmpc=1%7C2%7C0%7C0%7C0%7C&rmtp=29587896-0243-4d98-8503-6d2d2ed29120&rmbb=BB&fc=n&greatDealDiscount=0&bb=BB&price=pp#page",
  "scraped_at": "2026-12-01T04:31:32.220Z",
  "tour_operator": "TUI",
  "travel_date": "2026-12-24",
  "no_of_nights": 7,
  "adults": 2,
  "children": 0,
  "infants": 0,
  "sales_price": 1151.6,
  "price_per_person": 575.8,
  "currency": "GBP",
  "discount": 0,
  "tourist_tax_total": 0,
  "promotion_code": "",
  "promotion_discount": 0,
  "country": "Albania",
  "destination": "Tirana",
  "resort": "Tirana",
  "accommodation": "New W Hotel",
  "quote_title": "New W Hotel",
  "board_basis": "Bed and Breakfast",
  "room_type": "Double Standard Room",
  "check_in_date_time": "2026-12-24",
  "transfer_type": "None",
  "hotel_description": "",
  "hotel_images": [
    "https://cdn.images.tui/tui-images/31129f8e14450ad04714958fe503e365.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/5897fde474e7bfc8a80b6b42da0070fe.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/418f9573d0a97afce15c8e5c07e0679c.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/091937beca403ecb88d4f92dc5f1425a.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/fe3033a2134bb8be8a3f4f3505bb9bd2.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/18a34a9fcb5d67dfee593164e6663ef0.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/23b47105848d2e5dc5d0bbdb8bf030fe.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/f346a08244af520d2494aac9095fa037.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/7becdab376cde5918503ff73915aa0c2.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/c0288cd5cc03d24d05b7e98a8c545c70.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/84ce97f6b7247105197bbbbdefa57a44.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/f6151f42030b9e6757c3b8922ae42d15.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/1fd39aeefda1045ce87e8896520a69df.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/15e6f426438330f45f2b2b7f8a9bdfc3.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/83fad477fc85eb1b80e2a16c3e845b2d.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/b8328ca9a910ef742c77ea856a3c3a33.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/af346ff995ace347e1d19b9833e09ef4.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/f9cb56b9a8be03716109288072f7df09.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/cbaa5b87de7d7cd79b09ffb2a2d76a9f.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/ffe1d97c22ada5417a9e0a5e563ea97b.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/2ea46a545a768ba77458d4f44fc545cc.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://content.tui.co.uk/adamtui/2023_3/1_13/5705f32f-0d6b-4684-beea-afb800e04877/LOC_L64442_shutterstock_1971148493WebOriginalCompressed.jpg?i10c=img.resize(width:488);img.crop(width:488%2Cheight:274)",
    "https://content.tui.co.uk/adamtui/2016_12/18_13/1da2db69-c303-475d-ab30-a6e000d67a39/LIB_SHU_16_F0844WebOriginalCompressed.jpg?i10c=img.resize(width:488);img.crop(width:488%2Cheight:274)"
  ],
  "room_images": [],
  "flights": [
    {
      "flight_number": "W95703",
      "flight_type": "outbound",
      "departing_airport": "LGW",
      "departing_airport_name": "London Gatwick",
      "departure_date_time": "2026-12-24T05:00",
      "arrival_airport": "TIA",
      "arrival_airport_name": "Tirana International",
      "arrival_date_time": "2026-12-24T09:00"
    },
    {
      "flight_number": "W95704",
      "flight_type": "return",
      "departing_airport": "TIA",
      "departing_airport_name": "Tirana International",
      "departure_date_time": "2026-12-31T09:45",
      "arrival_airport": "LGW",
      "arrival_airport_name": "London Gatwick",
      "arrival_date_time": "2026-12-31T11:55"
    }
  ],
  "transfers": [],
  "included_luggage": [],
  "star_rating": "4",
  "review_score": 4.3
}
```
</details>

### tui-holiday - second import (same capture)

- Supplier: tui (Tui); created=false; spec existed; specNeedsReview=true
- Message: Imported from Tui using an UNAPPROVED extraction spec. Some fields were read by AI from the page - check them.
- aiFilled: sales_price, price_per_person
- AI: key present; usage calls 0 {}; tokens prompt 0 / completion 0 / total 0; attempts {"extractFields":1}; wall 11 ms
- Fallback planned: [package-holiday] sales_price, price_per_person
- Slice lengths sent: 2233 (+itinerary window 0)
- Fallback answer source (cache hit = replayed, nothing spent): cache=hit
- Model answered: sales_price, price_per_person
- Verified: sales_price=1151.6, price_per_person=575.8
- Rejected: (none)
- Validation (ok): no issues

| Field | Value |
|---|---|
| package_type | package-holiday |
| tour_operator | TUI |
| accommodation | New W Hotel |
| cruise_line | - |
| ship_name | - |
| cruise_title | - |
| country | Albania |
| destination | Tirana |
| resort | Tirana |
| board_basis | Bed and Breakfast |
| room_type | Double Standard Room |
| cabin_type | - |
| travel_date | 2026-12-24 |
| cruise_date | - |
| no_of_nights | 7 |
| adults | 2 |
| children | 0 |
| infants | 0 |
| sales_price | 1151.6 |
| price_per_person | 575.8 |
| currency | GBP |
| itinerary days | 0 |
| images (hotel/room) | 23/0 |
| flights | 2 leg(s) |
|  | outbound: LGW (London Gatwick) -> TIA (Tirana International) / dep 2026-12-24T05:00 / arr 2026-12-24T09:00 / W95703 |
|  | return: TIA (Tirana International) -> LGW (London Gatwick) / dep 2026-12-31T09:45 / arr 2026-12-31T11:55 / W95704 |

Config after: hasSpec=true, fieldRules=20, specNeedsReview=true, generated in this run=false, repairCandidates={"sales_price":1}, repairedFields=[], aiEmpty={}

<details><summary>Full quote</summary>

```json
{
  "source_url": "https://retailagents.tui.co.uk/retail/bookaccommodation?productCode=202061&tab=overview&noOfAdults=2&noOfChildren=0&childrenAge=&duration=7&flexibleDays=7&airports%5B%5D=LGW&flexibility=true&noOfSeniors=0&when=24-12-2026&pkg=8477085176/3/357/7&tra_o=Eb7e3d23777613d545aed4b06e2b0fcec&tra_i=E462d4953a55e57511cd92455894590d0&units%5B%5D=ALB:COUNTRY&packageId=202061A104367117980704000001798070400000W9570317986752000001798675200000W9570429587896-0243-4d98-8503-6d2d2ed291208477085176/3/357/7&index=2&multiSelect=true&brandType=T&bb=BB&room=&isVilla=false&searchType=search&durationCode=7115&rmpc=1%7C2%7C0%7C0%7C0%7C&rmtp=29587896-0243-4d98-8503-6d2d2ed29120&rmbb=BB&fc=n&greatDealDiscount=0&bb=BB&price=pp#page",
  "scraped_at": "2026-12-01T04:31:33.195Z",
  "tour_operator": "TUI",
  "travel_date": "2026-12-24",
  "no_of_nights": 7,
  "adults": 2,
  "children": 0,
  "infants": 0,
  "sales_price": 1151.6,
  "price_per_person": 575.8,
  "currency": "GBP",
  "discount": 0,
  "tourist_tax_total": 0,
  "promotion_code": "",
  "promotion_discount": 0,
  "country": "Albania",
  "destination": "Tirana",
  "resort": "Tirana",
  "accommodation": "New W Hotel",
  "quote_title": "New W Hotel",
  "board_basis": "Bed and Breakfast",
  "room_type": "Double Standard Room",
  "check_in_date_time": "2026-12-24",
  "transfer_type": "None",
  "hotel_description": "",
  "hotel_images": [
    "https://cdn.images.tui/tui-images/31129f8e14450ad04714958fe503e365.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/5897fde474e7bfc8a80b6b42da0070fe.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/418f9573d0a97afce15c8e5c07e0679c.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/091937beca403ecb88d4f92dc5f1425a.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/fe3033a2134bb8be8a3f4f3505bb9bd2.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/18a34a9fcb5d67dfee593164e6663ef0.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/23b47105848d2e5dc5d0bbdb8bf030fe.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/f346a08244af520d2494aac9095fa037.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/7becdab376cde5918503ff73915aa0c2.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/c0288cd5cc03d24d05b7e98a8c545c70.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/84ce97f6b7247105197bbbbdefa57a44.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/f6151f42030b9e6757c3b8922ae42d15.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/1fd39aeefda1045ce87e8896520a69df.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/15e6f426438330f45f2b2b7f8a9bdfc3.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/83fad477fc85eb1b80e2a16c3e845b2d.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/b8328ca9a910ef742c77ea856a3c3a33.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/af346ff995ace347e1d19b9833e09ef4.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/f9cb56b9a8be03716109288072f7df09.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/cbaa5b87de7d7cd79b09ffb2a2d76a9f.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/ffe1d97c22ada5417a9e0a5e563ea97b.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://cdn.images.tui/tui-images/2ea46a545a768ba77458d4f44fc545cc.jpg?crop=edges&fit=crop&w=1080&h=608&q=70&auto=format",
    "https://content.tui.co.uk/adamtui/2023_3/1_13/5705f32f-0d6b-4684-beea-afb800e04877/LOC_L64442_shutterstock_1971148493WebOriginalCompressed.jpg?i10c=img.resize(width:488);img.crop(width:488%2Cheight:274)",
    "https://content.tui.co.uk/adamtui/2016_12/18_13/1da2db69-c303-475d-ab30-a6e000d67a39/LIB_SHU_16_F0844WebOriginalCompressed.jpg?i10c=img.resize(width:488);img.crop(width:488%2Cheight:274)"
  ],
  "room_images": [],
  "flights": [
    {
      "flight_number": "W95703",
      "flight_type": "outbound",
      "departing_airport": "LGW",
      "departing_airport_name": "London Gatwick",
      "departure_date_time": "2026-12-24T05:00",
      "arrival_airport": "TIA",
      "arrival_airport_name": "Tirana International",
      "arrival_date_time": "2026-12-24T09:00"
    },
    {
      "flight_number": "W95704",
      "flight_type": "return",
      "departing_airport": "TIA",
      "departing_airport_name": "Tirana International",
      "departure_date_time": "2026-12-31T09:45",
      "arrival_airport": "LGW",
      "arrival_airport_name": "London Gatwick",
      "arrival_date_time": "2026-12-31T11:55"
    }
  ],
  "transfers": [],
  "included_luggage": [],
  "star_rating": "4",
  "review_score": 4.3
}
```
</details>

### Second pass vs first

```json
{
  "comparable": true,
  "changedQuoteFields": [],
  "specGeneratedFirst": false,
  "specGeneratedSecond": false,
  "aiFilledFirst": [
    "sales_price",
    "price_per_person"
  ],
  "aiFilledSecond": [
    "sales_price",
    "price_per_person"
  ],
  "aiCallsFirst": 1,
  "aiCallsSecond": 0,
  "aiAttemptsFirst": {
    "extractFields": 1
  },
  "aiAttemptsSecond": {
    "extractFields": 1
  },
  "repairCandidateCountsAfterFirst": {
    "sales_price": 1
  },
  "repairCandidateCountsAfterSecond": {
    "sales_price": 1
  },
  "repairedFieldsAfterSecond": [],
  "answerSourceFirst": [
    "answered"
  ],
  "answerSourceSecond": [
    "cached"
  ],
  "aiEmptyAfterFirst": {},
  "aiEmptyAfterSecond": {}
}
```

## Final in-memory config of touched suppliers

```json
[
  {
    "supplierKey": "easyjet",
    "hasSpec": true,
    "specFieldRules": 18,
    "specPackageType": null,
    "specHasWait": true,
    "specNeedsReview": true,
    "specGeneratedInThisRun": false,
    "repairCandidates": {},
    "repairedFields": {},
    "repairRejected": {},
    "repairRollbacks": {},
    "aiEmpty": {}
  },
  {
    "supplierKey": "jet2holidays",
    "hasSpec": true,
    "specFieldRules": 22,
    "specPackageType": null,
    "specHasWait": true,
    "specNeedsReview": true,
    "specGeneratedInThisRun": false,
    "repairCandidates": {},
    "repairedFields": {},
    "repairRejected": {},
    "repairRollbacks": {},
    "aiEmpty": {}
  },
  {
    "supplierKey": "tui-cruise",
    "hasSpec": true,
    "specFieldRules": 18,
    "specPackageType": "cruise",
    "specHasWait": true,
    "specNeedsReview": true,
    "specGeneratedInThisRun": true,
    "repairCandidates": {},
    "repairedFields": {},
    "repairRejected": {},
    "repairRollbacks": {},
    "aiEmpty": {}
  },
  {
    "supplierKey": "tui",
    "hasSpec": true,
    "specFieldRules": 20,
    "specPackageType": "package-holiday",
    "specHasWait": true,
    "specNeedsReview": true,
    "specGeneratedInThisRun": false,
    "repairCandidates": {
      "sales_price": [
        {
          "rule": {
            "from": "text",
            "regex": "(?:^|\\n)[ \\t]*(Total[ \\t]+Price[ \\t]*:?[ \\t]*£[ \\t]*\\d[^\\n]*)",
            "group": 1,
            "transform": "number",
            "origin": "ai-repaired",
            "strategy": "inline-label"
          },
          "strategy": "inline-label",
          "confirmations": 1,
          "misses": 0,
          "captureKeys": [
            "5760b8165d282ef3"
          ],
          "orgKeys": [
            "72aa6ddcabdc76fa"
          ],
          "firstSeenAt": "2026-12-01T04:31:33.178Z",
          "lastSeenAt": "2026-12-01T04:31:33.201Z"
        }
      ]
    },
    "repairedFields": {},
    "repairRejected": {},
    "repairRollbacks": {},
    "aiEmpty": {}
  }
]
```
