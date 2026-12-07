export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { registerLangfuse } = await import("./server/trace/langfuse");
    registerLangfuse();
  }
}
