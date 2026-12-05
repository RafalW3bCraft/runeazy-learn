## Overview

AWS CloudFormation creates and updates a group of resources, a stack, from a template. When you change the template and update the stack, CloudFormation compares it with the stack and changes only the resources that differ. What it does to each one depends on which property you changed. Here the stack orders has a database, OrdersDb, holding 40 GiB, and an app server that reads the database endpoint. You edit one property of the database, read the change set, choose the UpdateReplacePolicy, and can make the app server step fail.

## How it works

- **Each property has an update behaviour:** the resource reference ends every property with an "Update requires" line. For AWS::RDS::DBInstance, Tags is No interruption, DBInstanceClass is Some interruptions and DBInstanceIdentifier is Replacement.
- **Replacement creates first and deletes last:** for a replacement CloudFormation creates a new resource with a new physical ID, points dependent resources at it, and deletes the old one in a cleanup phase once the update has succeeded. Renaming OrdersDb deletes the old DB instance and its 40 GiB.
- **A change set shows it before it runs:** a change set lists each resource with its Action, a Replacement field (True, False or Conditional) and a PolicyAction. Nothing changes until you execute it, and you can create as many as you need.
- **UpdateReplacePolicy decides the old resource:** Delete is the default. Snapshot takes a snapshot of the old resource first, and Retain leaves it running outside the stack, still charged. DeletionPolicy does not apply to a replaced resource.
- **A failed update rolls back:** if a step fails, CloudFormation returns the stack to its previous working state, UPDATE_ROLLBACK_COMPLETE, and deletes the new resources it created. The old database was never deleted, so no data is lost.
- **The replacement starts empty:** the new DB instance is built from the template's properties, not from the old one's data. To carry the data across, AWS says to take a snapshot and add DBSnapshotIdentifier in the same update. This model does not do that, so the app sees 0 GiB after a replacement.

## Try it

1. Press play at the defaults: the template renames the DB instance. **Data lost** reads 40 GiB and **Replacement** True.
2. Set **Template change** to DBInstanceClass. **Resources replaced** reads 0 and **Interruptions** 1.
3. Set **Template change** back to DBInstanceIdentifier and **UpdateReplacePolicy** to Snapshot. **Data lost** reads 0 GiB and **Snapshots kept** 1.
4. Set **UpdateReplacePolicy** back to Delete and switch on **App server step fails**. **Stack status** reads UPDATE_ROLLBACK_COMPLETE and **Data lost** 0 GiB.

## Sources

- [Understand update behaviors of stack resources (AWS CloudFormation User Guide)](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/using-cfn-updating-stacks-update-behaviors.html): the three update behaviours; a replacement creates the new resource first, changes references, then deletes the old one; the behaviour of each property is in the resource reference
- [AWS::RDS::DBInstance (CloudFormation Template Reference)](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-rds-dbinstance.html): Tags "No interruption", DBInstanceClass "Some interruptions", DBInstanceIdentifier "Replacement"; take a snapshot before a replacement or the data is lost; restore with DBSnapshotIdentifier; automated snapshots are deleted with a replaced DB instance
- [UpdateReplacePolicy attribute (CloudFormation Template Reference)](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-attribute-updatereplacepolicy.html): Delete by default, Snapshot or Retain for the old resource of a replacement; retained resources leave the stack's scope and stay charged
- [DeletionPolicy attribute (CloudFormation Template Reference)](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-attribute-deletionpolicy.html): applies to stack deletion and to resources removed from the template, not to replaced resources
- [Update CloudFormation stacks using change sets (AWS CloudFormation User Guide)](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/using-cfn-updating-stacks-changesets.html): a change set previews the changes, nothing changes until it is executed, and it does not guarantee success
- [ResourceChange (AWS CloudFormation API Reference)](https://docs.aws.amazon.com/AWSCloudFormation/latest/APIReference/API_ResourceChange.html): the Action, Replacement and PolicyAction fields of a change set
- [View CloudFormation stack events (AWS CloudFormation User Guide)](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/view-stack-events.html): stack status codes, including UPDATE_COMPLETE_CLEANUP_IN_PROGRESS and UPDATE_ROLLBACK_COMPLETE
- [Update stacks directly (AWS CloudFormation User Guide)](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/using-cfn-updating-stacks-direct.html): a failed stack update is rolled back automatically
- [Roll back your CloudFormation stack on alarm breach with rollback triggers (AWS CloudFormation User Guide)](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/using-cfn-rollback-triggers.html): up to 5 alarms and a monitoring time of 0 to 180 minutes before old resources are cleaned up
- [Prevent updates to stack resources (AWS CloudFormation User Guide)](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/protect-stack-resources.html): stack policies and the Update:Modify, Update:Replace and Update:Delete actions
- [DependsOn attribute (CloudFormation Template Reference)](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-attribute-dependson.html): a resource that another one references is updated first
