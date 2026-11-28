/** Single local user for the MVP. Data model already supports multiple users. */
export const LOCAL_USER_ID = "local-user";

/** Number of recent messages sent to the LLM as short-term context. */
export const RECENT_HISTORY_LIMIT = 12;

/** Maximum long-term memories injected per request. */
export const MEMORY_CONTEXT_LIMIT = 8;

/** Past-due plans offered as follow-up topics per request. */
export const DUE_THREAD_LIMIT = 2;

/** Session episodes injected per request (the latest one plus related ones). */
export const EPISODE_CONTEXT_LIMIT = 3;

/** Recent turns used to expand the memory retrieval query. */
export const QUERY_CONTEXT_TURNS = 3;

/** Existing memories shown to the extraction LLM for duplicate avoidance. */
export const EXTRACTION_EXISTING_LIMIT = 40;

/** Run memory extraction once this many user turns are pending. */
export const EXTRACTION_TURN_INTERVAL = 3;

/** Days until a "organize into notebook" follow-up becomes due. */
export const FOLLOW_UP_DELAY_DAYS = 1;
