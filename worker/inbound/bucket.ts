/** R2 deletes at most this many keys per call. */
const DELETE_BATCH = 1000;

/** Deletes every object under a prefix, a page of keys at a time. */
export async function deletePrefix(bucket: R2Bucket, prefix: string): Promise<void> {
  for (;;) {
    const listed = await bucket.list({ prefix, limit: DELETE_BATCH });
    if (listed.objects.length === 0) return;
    await bucket.delete(listed.objects.map((object) => object.key));
  }
}
