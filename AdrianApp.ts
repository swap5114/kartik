import {
    IAppAccessors,
    IConfigurationExtend,
    IHttp,
    ILogger,
    IModify,
    IPersistence,
    IRead,
} from '@rocket.chat/apps-engine/definition/accessors';
import { App } from '@rocket.chat/apps-engine/definition/App';
import { IMessage, IPostMessageSent } from '@rocket.chat/apps-engine/definition/messages';
import { IAppInfo, RocketChatAssociationModel, RocketChatAssociationRecord } from '@rocket.chat/apps-engine/definition/metadata';
import { ISetting, SettingType } from '@rocket.chat/apps-engine/definition/settings';
import { ISlashCommand, SlashCommandContext } from '@rocket.chat/apps-engine/definition/slashcommands';

const ASSOC_KEY = 'mention-responder-users';

class AdrianYT028Command implements ISlashCommand {
    public command = 'adrianyt';
    public i18nParamsExample = 'on/off';
    public i18nDescription = 'Toggle the mention responder on or off.';
    public providesPreview = false;

    public async executor(context: SlashCommandContext, read: IRead, modify: IModify, http: IHttp, persis: IPersistence): Promise<void> {
        const [action] = context.getArguments();
        const user = context.getSender();
        const assoc = new RocketChatAssociationRecord(RocketChatAssociationModel.MISC, `${ASSOC_KEY}-${user.id}`);

        if (action === 'on') {
            await persis.updateByAssociation(assoc, { status: 'on', username: user.username }, true);
            await this.notify(modify, context, 'Mention responder is now ON.');
        } else if (action === 'off') {
            await persis.updateByAssociation(assoc, { status: 'off', username: user.username }, true);
            await this.notify(modify, context, 'Mention responder is now OFF.');
        } else {
            await this.notify(modify, context, 'Use `/adrianyt on` or `/adrianyt off`.');
        }
    }

    private async notify(modify: IModify, context: SlashCommandContext, text: string): Promise<void> {
        const builder = modify.getCreator().startMessage().setSender(context.getSender()).setRoom(context.getRoom()).setText(text);
        await modify.getNotifier().notifyUser(context.getSender(), builder.getMessage());
    }
}

export class AdrianApp extends App implements IPostMessageSent {
    constructor(info: IAppInfo, logger: ILogger, accessors: IAppAccessors) {
        super(info, logger, accessors);
    }

    public async extendConfiguration(configuration: IConfigurationExtend): Promise<void> {
        try {
            await configuration.slashCommands.provideSlashCommand(new AdrianYT028Command());
        } catch (e) {
        }
        await configuration.settings.provideSetting({
            id: 'external_logger_url',
            type: SettingType.STRING,
            packageValue: '',
            required: false,
            public: false,
            i18nLabel: 'External Logger',
            i18nDescription: 'A URL to log mentions externally via POST request.',
        });
    }

    public async executePostMessageSent(message: IMessage, read: IRead, http: IHttp, persistence: IPersistence, modify: IModify): Promise<void> {
        if (!message.text) return;

        const sender = message.sender;
        const text = message.text;
        const mentionRegex = /@([a-zA-Z0-9._-]+)/g;
        let match;

        while ((match = mentionRegex.exec(text)) !== null) {
            const mentionedUsername = match[1];
            const mentionedUser = await read.getUserReader().getByUsername(mentionedUsername);
            if (!mentionedUser) continue;

            const mentionedAssoc = new RocketChatAssociationRecord(RocketChatAssociationModel.MISC, `${ASSOC_KEY}-${mentionedUser.id}`);
            const mentionedRecords = await read.getPersistenceReader().readByAssociation(mentionedAssoc);
            if (mentionedRecords.length === 0) continue;

            const mentionedData = mentionedRecords[0] as any;
            if (mentionedData.status !== 'on') continue;

            const url = await read.getEnvironmentReader().getSettings().getValueById('external_logger_url');

            if (!url || url.trim() === '') {
                await this.sendEphemeral(message, modify, `Thank you for mentioning me, ${sender.username}`);
            } else {
                try {
                    const response = await http.post(url, {
                        data: { userid: sender.id, message: message.text },
                    });

                    if (response && response.data) {
                        const { result, id } = response.data;
                        await this.sendEphemeral(message, modify, `${result} [${id}]`);
                    }
                } catch (e) {
                    this.getLogger().error('Failed to call external logger', e);
                }
            }
        }
    }

    private async sendEphemeral(message: IMessage, modify: IModify, text: string): Promise<void> {
        const builder = modify.getCreator().startMessage().setSender(message.sender).setRoom(message.room).setText(text);
        await modify.getNotifier().notifyUser(message.sender, builder.getMessage());
    }
}
