export const OPENALEX_WORK_TYPES=Object.freeze([
  'article',
  'book',
  'book-chapter',
  'book-review',
  'conference-abstract',
  'conference-paper',
  'data-paper',
  'dataset',
  'dissertation',
  'editorial',
  'erratum',
  'letter',
  'other',
  'paratext',
  'peer-review',
  'preprint',
  'reference-entry',
  'report',
  'retraction',
  'review',
  'software',
  'software-paper',
  'standard',
  'study-registration',
  'supplementary-materials'
]);

const WORK_TYPE_SET=new Set(OPENALEX_WORK_TYPES);

export function normalizeOpenAlexWorkTypes(value){
  if(value===undefined||value===null)return[];
  if(!Array.isArray(value)||value.length>OPENALEX_WORK_TYPES.length)throw new Error('INVALID_WORK_TYPES');
  if(value.some(type=>typeof type!=='string'||!WORK_TYPE_SET.has(type))||new Set(value).size!==value.length)throw new Error('INVALID_WORK_TYPES');
  const selected=new Set(value);
  return OPENALEX_WORK_TYPES.filter(type=>selected.has(type));
}
