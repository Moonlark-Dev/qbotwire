import { describe, expect, it } from 'vitest'
import type { GatewayEvent } from '@/types'
import { eventSummary, formatEvent, stripMentions, type EventLookup } from './events'

function event(type: string, data: unknown): GatewayEvent {
  return {
    id: 'evt-1',
    seq: 7,
    type,
    receivedAt: '2026-11-07T12:00:00.000Z',
    data,
  }
}

const lookup: EventLookup = {
  appId: '102030405',
  user: (openid) => {
    if (openid === 'member-1') {
      return { name: '小灯', avatar: null, unionOpenid: 'union-cache' }
    }
    if (openid === 'u-9') {
      return { name: '缓存用户', avatar: 'https://example.com/u9.png' }
    }
    return undefined
  },
  group: (openid) =>
    openid === 'group-1'
      ? { name: 'Moonlark 开发者群', avatar: 'https://example.com/g.png' }
      : undefined,
}

describe('stripMentions', () => {
  it('removes qq mention markers and trims', () => {
    expect(stripMentions('<@!openid1> 你好 <@openid2>')).toBe('你好')
  })
})

describe('formatEvent', () => {
  it('formats a group message with author and group fields', () => {
    const view = formatEvent(
      event('GROUP_AT_MESSAGE_CREATE', {
        id: 'msg-1',
        content: '<@!bot> 在吗',
        group_openid: 'group-1',
        author: {
          id: 'member-1',
          member_openid: 'member-1',
          union_openid: 'union-1',
        },
        timestamp: '2026-11-07T12:00:00Z',
        attachments: [{ url: 'https://example.com/a.png' }],
      }),
    )
    expect(view.title).toBe('群聊 @ 消息')
    expect(view.subtitle).toBe('在吗')
    expect(view.category).toBe('message')
    expect(view.fields.map((field) => field.label)).toContain('群 OpenID')
    expect(view.fields.find((field) => field.label === '成员 OpenID')?.value).toBe(
      'member-1',
    )
    expect(view.fields.find((field) => field.label === '附件')?.value).toBe('1 个')
  })

  it('formats a plain group message as a group message', () => {
    const view = formatEvent(
      event('GROUP_MESSAGE_CREATE', {
        id: 'msg-10',
        content: 'test',
        group_id: 'group-10',
        group_openid: 'group-10',
        author: {
          id: 'member-10',
          member_openid: 'member-10',
          union_openid: 'union-10',
          username: 'SunaōkamiNya',
        },
        timestamp: '2026-11-08T08:20:43+08:00',
      }),
    )
    expect(view.title).toBe('群聊消息')
    expect(view.category).toBe('message')
    expect(view.subtitle).toBe('test')
    expect(view.fields.find((field) => field.label === '群 OpenID')?.value).toBe(
      'group-10',
    )
    expect(view.fields.find((field) => field.label === '成员 OpenID')?.value).toBe(
      'member-10',
    )
  })

  it('formats a c2c message', () => {
    const view = formatEvent(
      event('C2C_MESSAGE_CREATE', {
        id: 'msg-2',
        content: '你好',
        author: { id: 'u-1', user_openid: 'u-1' },
      }),
    )
    expect(view.title).toBe('单聊消息')
    expect(view.fields.find((field) => field.label === '用户 OpenID')?.value).toBe('u-1')
  })

  it('formats guild messages with channel information', () => {
    const view = formatEvent(
      event('AT_MESSAGE_CREATE', {
        id: 'msg-3',
        content: '频道消息',
        guild_id: 'guild-1',
        channel_id: 'channel-1',
        author: { id: 'user-1', username: '旅人', avatar: 'https://example.com/avatar.png' },
      }),
    )
    expect(view.title).toBe('频道 @ 消息')
    expect(view.fields.find((field) => field.label === '发送者')?.value).toBe('旅人')
    expect(view.fields.find((field) => field.label === '频道 ID')?.value).toBe('guild-1')
  })

  it('falls back to a generic view for unknown dispatch types', () => {
    const view = formatEvent(
      event('SOMETHING_NEW', { id: 'abc', guild_id: 'g1', nested: { a: 1 } }),
    )
    expect(view.title).toBe('SOMETHING_NEW')
    expect(view.category).toBe('unknown')
    expect(view.subtitle).toBe('abc')
  })

  it('summarizes content for the event list', () => {
    const summary = eventSummary(
      event('GROUP_AT_MESSAGE_CREATE', {
        content: '<@!bot> 一条消息',
        author: { member_openid: 'u' },
        group_openid: 'g',
      }),
    )
    expect(summary).toBe('一条消息')
  })

  it('resolves the group, author and mentions from the local cache', () => {
    const view = formatEvent(
      event('GROUP_AT_MESSAGE_CREATE', {
        id: 'msg-20',
        content: '<@!member-1> 你好',
        group_openid: 'group-1',
        author: {
          id: 'member-1',
          member_openid: 'member-1',
          union_openid: 'union-api',
        },
        mentions: [
          { id: 'member-1', member_openid: 'member-1' },
          { id: 'member-2', member_openid: 'member-2', username: '路人', bot: true },
        ],
      }),
      lookup,
    )

    expect(view.group).toMatchObject({
      kind: 'group',
      openid: 'group-1',
      name: 'Moonlark 开发者群',
      avatar: 'https://example.com/g.png',
      fromCache: true,
    })
    expect(view.author).toMatchObject({
      kind: 'user',
      openid: 'member-1',
      name: '小灯',
      avatar: 'https://q.qlogo.cn/qqapp/102030405/member-1/100',
      unionOpenid: 'union-api',
      fromCache: true,
    })
    expect(view.mentions?.map((mention) => mention.name)).toEqual(['小灯', '路人'])
    expect(view.mentions?.[1].bot).toBe(true)

    const groupField = view.fields.find((item) => item.label === '群 OpenID')
    expect(groupField?.entity?.name).toBe('Moonlark 开发者群')
    const authorField = view.fields.find((item) => item.label === '成员 OpenID')
    expect(authorField?.entity?.name).toBe('小灯')
    const mentionField = view.fields.find((item) => item.label === '提及')
    expect(mentionField?.entities?.map((entity) => entity.name)).toEqual(['小灯', '路人'])
  })

  it('prefers names and avatars carried by the payload', () => {
    const view = formatEvent(
      event('AT_MESSAGE_CREATE', {
        id: 'msg-21',
        content: 'hi',
        guild_id: 'guild-1',
        channel_id: 'channel-1',
        author: {
          id: 'member-1',
          username: '频道里的旅人',
          avatar: 'https://example.com/avatar.png',
        },
      }),
      lookup,
    )

    expect(view.author).toMatchObject({
      name: '频道里的旅人',
      avatar: 'https://example.com/avatar.png',
      fromCache: false,
    })
  })

  it('uses the cached name for a c2c author', () => {
    const view = formatEvent(
      event('C2C_MESSAGE_CREATE', {
        id: 'msg-22',
        content: '你好',
        author: { id: 'u-9', user_openid: 'u-9' },
      }),
      lookup,
    )

    expect(view.author).toMatchObject({
      openid: 'u-9',
      name: '缓存用户',
      avatar: 'https://example.com/u9.png',
    })
    expect(view.group).toBeNull()
  })

  // 2026-11-16 changelog: group events gained member_nickname / avatar and
  // union_group_openid; C2C events gained the sender nickname and avatar.
  it('shows the group nickname, avatar and union group openid from the payload', () => {
    const view = formatEvent(
      event('GROUP_AT_MESSAGE_CREATE', {
        id: 'msg-30',
        content: 'hi',
        group_openid: 'group-1',
        union_group_openid: 'union-group-9',
        author: {
          id: 'member-30',
          member_openid: 'member-30',
          member_nickname: '群里的昵称',
          member_role: 'owner',
          username: '小灯',
          avatar: 'https://example.com/m30.png',
        },
      }),
    )

    expect(view.author?.name).toBe('群里的昵称')
    expect(view.author?.avatar).toBe('https://example.com/m30.png')
    expect(view.fields.find((field) => field.label === '群昵称')?.value).toBe('群里的昵称')
    expect(view.fields.find((field) => field.label === '昵称')?.value).toBe('小灯')
    expect(view.fields.find((field) => field.label === 'Union 群 OpenID')?.value).toBe(
      'union-group-9',
    )
    expect(view.fields.find((field) => field.label === '群内角色')?.value).toBe('owner')
    expect(view.group?.unionOpenid).toBe('union-group-9')
  })

  it('formats group member events with the union group openid', () => {
    const view = formatEvent(
      event('GROUP_MEMBER_ADD', {
        timestamp: 1784276757,
        group_openid: 'group-1',
        member_openid: 'member-1',
        union_group_openid: 'union-group-1',
      }),
      lookup,
    )

    expect(view.title).toBe('群成员加入')
    expect(view.category).toBe('member')
    expect(view.fields.find((field) => field.label === '成员 OpenID')?.value).toBe('member-1')
    expect(view.fields.find((field) => field.label === 'Union 群 OpenID')?.value).toBe(
      'union-group-1',
    )
    expect(view.fields.find((field) => field.label === '时间')?.value).toBe(
      new Date(1784276757 * 1000).toISOString(),
    )
  })

  it('shows the c2c sender nickname from the payload', () => {
    const view = formatEvent(
      event('C2C_MESSAGE_CREATE', {
        id: 'msg-31',
        content: 'hi',
        author: {
          id: 'u-31',
          user_openid: 'u-31',
          username: '新朋友',
          avatar: 'https://example.com/u31.png',
        },
      }),
    )

    expect(view.author?.name).toBe('新朋友')
    expect(view.fields.find((field) => field.label === '昵称')?.value).toBe('新朋友')
  })

  // 戳一戳 is delivered as a message event with message_type=104 and `nudge`.
  it('formats a group poke with its sender, receiver and action', () => {
    const view = formatEvent(
      event('GROUP_AT_MESSAGE_CREATE', {
        id: 'poke-1',
        content: '小华戳了戳你',
        timestamp: '2026-12-24T21:53:39+08:00',
        group_openid: 'group-1',
        message_type: 104,
        author: {
          id: 'member-poke',
          username: '小华',
          member_openid: 'member-poke',
          member_nickname: '小华',
          union_openid: 'union-poke',
        },
        nudge: {
          from: {
            id: 'member-poke',
            username: '小华',
            member_openid: 'member-poke',
            member_nickname: '小华',
            union_openid: 'union-poke',
          },
          to: {
            id: 'bot-poke',
            username: '机器人123',
            bot: true,
            member_openid: 'bot-poke',
            is_you: true,
            member_nickname: '机器人123',
          },
          action: '戳一戳',
        },
      }),
      lookup,
    )

    expect(view.title).toBe('群聊戳一戳')
    expect(view.subtitle).toBe('小华戳了戳你')
    expect(view.category).toBe('message')
    expect(view.fields.find((field) => field.label === '发起者')?.value).toBe('小华')
    expect(view.fields.find((field) => field.label === '发起者 OpenID')?.value).toBe('member-poke')
    expect(view.fields.find((field) => field.label === '接收者')?.value).toBe('机器人123')
    expect(view.fields.find((field) => field.label === '接收者 OpenID')?.value).toBe('bot-poke')
    expect(view.fields.find((field) => field.label === '戳一戳动作')?.value).toBe('戳一戳')
    expect(view.fields.find((field) => field.label === '接收者是当前机器人')?.value).toBe('是')
  })

  it('formats a c2c poke', () => {
    const view = formatEvent(
      event('C2C_MESSAGE_CREATE', {
        id: 'poke-2',
        content: '小华戳了戳你',
        message_type: 104,
        author: { id: 'u-poke', user_openid: 'u-poke', username: '小华' },
        nudge: {
          from: { id: 'u-poke', username: '小华', user_openid: 'u-poke' },
          to: { id: 'bot-poke', username: '机器人123', user_openid: 'bot-poke' },
          action: '戳一戳',
        },
      }),
    )

    expect(view.title).toBe('单聊戳一戳')
    expect(view.fields.find((field) => field.label === '发起者')?.value).toBe('小华')
    expect(view.fields.find((field) => field.label === '接收者 OpenID')?.value).toBe('bot-poke')
  })

  // 2026-12-11 changelog: group bot state / permission / role events.
  it('formats the 2026-12-11 group bot state events', () => {
    const proactive = formatEvent(
      event('GROUP_BOT_PROACTIVE_MSG_CHANGE', {
        timestamp: 1796119332,
        group_openid: 'group-1',
        bot_openid: 'bot-1',
        op_member_openid: 'op-1',
        allow_proactive_msg: false,
        previous_allow_proactive_msg: true,
      }),
      lookup,
    )
    expect(proactive.title).toBe('机器人主动消息开关变更')
    expect(proactive.category).toBe('lifecycle')
    expect(proactive.fields.find((field) => field.label === '主动消息')?.value).toBe('关闭')
    expect(proactive.fields.find((field) => field.label === '变更前')?.value).toBe('开启')

    const scope = formatEvent(
      event('GROUP_BOT_RECV_SCOPE_CHANGE', {
        timestamp: 1796119332,
        group_openid: 'group-1',
        bot_openid: 'bot-1',
        op_member_openid: 'op-1',
        recv_msg_setting: 'all',
        previous_recv_msg_setting: 'only_mention',
      }),
    )
    expect(scope.title).toBe('机器人接收消息范围变更')
    expect(scope.fields.find((field) => field.label === '接收消息范围')?.value).toBe('all')

    const permission = formatEvent(
      event('GROUP_BOT_PERMISSION_CHANGE', {
        timestamp: 1796119332,
        group_openid: 'group-1',
        bot_openid: 'bot-1',
        op_member_openid: 'op-1',
        changes: [{ permission: 'recall_others_message', enabled: true }],
      }),
    )
    expect(permission.title).toBe('机器人管理员权限变更')
    expect(permission.fields.find((field) => field.label === '权限变更')?.value).toContain(
      '撤回他人消息',
    )
    expect(permission.fields.find((field) => field.label === '权限变更')?.value).toContain('开启')

    const role = formatEvent(
      event('GROUP_MEMBER_ROLE_CHANGE', {
        timestamp: 1796119332,
        group_openid: 'group-1',
        member_openid: 'bot-1',
        op_member_openid: 'op-1',
        member_role: 'admin',
        previous_member_role: 'member',
        admin_permissions: [
          { permission: 'remove_member', group_authorized: true },
          { permission: 'at_all_members', group_authorized: false },
        ],
      }),
    )
    expect(role.title).toBe('群成员角色变更')
    expect(role.category).toBe('member')
    expect(role.fields.find((field) => field.label === '角色')?.value).toBe('admin')
    expect(role.fields.find((field) => field.label === '管理员权限')?.value).toContain('已授权')
    expect(role.fields.find((field) => field.label === '管理员权限')?.value).toContain('未授权')
  })

  it('marks the retired group receive events as offline', () => {
    expect(formatEvent(event('GROUP_MSG_RECEIVE', {})).title).toContain('已下线')
    expect(formatEvent(event('GROUP_MSG_REJECT', {})).title).toContain('已下线')
  })
})
