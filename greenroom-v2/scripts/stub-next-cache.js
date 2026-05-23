// Stub next/cache so server actions can be invoked from a test script
module.exports = {
  revalidatePath: () => {},
  revalidateTag: () => {},
  unstable_cache: (fn) => fn,
};
