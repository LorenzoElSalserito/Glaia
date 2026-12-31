/** How an AI assistant starts Glaia's MCP server on this computer. */
export interface AssistantLaunch {
  command: string
  args: string[]
  env: Record<string, string>
  /** `process.platform`: how a terminal command is quoted. */
  platform: string
}
