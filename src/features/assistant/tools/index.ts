// 道具の一覧。
import type { BetaTool } from '@anthropic-ai/sdk/resources/beta/messages/messages'
import { isAdminRole, isSiteAdminRole } from '@/lib/roles'
import { askTools } from './ask.tools'
import { eventSongTools } from './event-song.tools'
import { feeTools } from './fee.tools'
import { generalTools } from './general.tools'
import { pollTools } from './poll.tools'
import { pollWriteTools } from './poll-write.tools'
import { postTools } from './post.tools'
import { postSongTools } from './post-song.tools'
import { postWriteTools } from './post-write.tools'
import { scheduleTools } from './schedule.tools'
import { scheduleTaskTools } from './schedule-task.tools'
import { scheduleWriteTools } from './schedule-write.tools'
import { shareTools } from './share.tools'
import { siteTools } from './site.tools'
import { songTools } from './song.tools'
import { songWriteTools } from './song-write.tools'
import { studioTools } from './studio.tools'
import type { AssistantTool } from './tool'

const ALL: AssistantTool[] = [
  ...askTools,
  ...generalTools,
  ...shareTools,
  ...scheduleTools,
  ...scheduleWriteTools,
  ...scheduleTaskTools,
  ...pollTools,
  ...pollWriteTools,
  ...studioTools,
  ...songTools,
  ...songWriteTools,
  ...eventSongTools,
  ...postTools,
  ...postWriteTools,
  ...postSongTools,
  ...feeTools,
  ...siteTools,
]

/** この人が使える道具。できない操作を AI に持ちかけさせないため、管理者用の道具はメンバーに渡さない */
export function toolsFor(role: string): AssistantTool[] {
  return ALL.filter((tool) => (!tool.adminOnly || isAdminRole(role)) && (!tool.siteAdminOnly || isSiteAdminRole(role)))
}

/** API に渡す形にする。並びと中身を毎回同じにすると、同じ部分の読み込みが安く済む */
export function toolDefinitions(role: string): BetaTool[] {
  return toolsFor(role).map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: { type: 'object', properties: tool.properties, required: tool.required ?? [] },
  }))
}
